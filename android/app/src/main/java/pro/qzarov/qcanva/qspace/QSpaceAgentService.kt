package pro.qzarov.qcanva.qspace

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import pro.qzarov.qcanva.MainActivity
import pro.qzarov.qcanva.R
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Keeps the storage node running while the phone serves and receives files
 * for the user's other devices. Started by the plugin ("phone as storage"),
 * after boot, and by [WatchdogWorker] if the system killed it.
 */
class QSpaceAgentService : Service() {
    companion object {
        private const val TAG = "QSpaceAgentService"

        /**
         * Foreground service type, kept in one place together with
         * android:foregroundServiceType in AndroidManifest.xml.
         * connectedDevice: the phone talks to the user's own devices over the
         * network; its prerequisite is CHANGE_WIFI_MULTICAST_STATE (mDNS).
         * Fallback if a vendor treats it badly: FOREGROUND_SERVICE_TYPE_SPECIAL_USE
         * plus FOREGROUND_SERVICE_SPECIAL_USE and the subtype property.
         */
        const val FGS_TYPE = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE

        const val ACTION_START = "pro.qzarov.qcanva.qspace.START"
        const val ACTION_STOP = "pro.qzarov.qcanva.qspace.STOP"
        const val ACTION_PAUSE = "pro.qzarov.qcanva.qspace.PAUSE"
        const val ACTION_RESUME = "pro.qzarov.qcanva.qspace.RESUME"

        private const val CHANNEL_ID = "qspace_agent"
        private const val NOTIFICATION_ID = 4101
        private const val NETWORK_DEBOUNCE_MS = 1_000L
        private const val START_RETRY_FIRST_MS = 30_000L
        private const val START_RETRY_MAX_MS = 15 * 60_000L
        private const val TRANSFER_WAKELOCK_TIMEOUT_MS = 10 * 60_000L

        @Volatile
        var isAlive = false
            private set

        /** Throws IllegalStateException (ForegroundServiceStartNotAllowedException) when Android refuses a background start. */
        fun start(context: Context) {
            ContextCompat.startForegroundService(
                context,
                Intent(context, QSpaceAgentService::class.java).setAction(ACTION_START),
            )
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, QSpaceAgentService::class.java))
        }
    }

    private lateinit var worker: ExecutorService
    private val main = Handler(Looper.getMainLooper())
    private var multicastLock: WifiManager.MulticastLock? = null
    private var transferWakeLock: PowerManager.WakeLock? = null
    private var transferWifiLock: WifiManager.WifiLock? = null
    private val lockGuard = Any()
    private val releaseTransferLocksTimeout = Runnable { releaseTransferLocks() }
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private val networkFilter = NetworkChangeFilter()
    private var lastText: String = ""
    private var paused = false

    @Volatile
    private var destroyed = false

    @Volatile
    private var sessionGen: Long = 0L

    private val onEvent: (JSONObject) -> Unit = { event ->
        if (!destroyed) {
            when (event.optString("type")) {
                "downloadProgress", "uploadProgress" -> {
                    acquireTransferLocks()
                }
                "cycleFinished", "paused", "resumed", "state", "error", "stopped",
                "downloadFinished", "uploadFinished" ->
                    postWorker { refreshNotification() }
            }
        }
    }

    private val networkChanged = Runnable {
        postWorker {
            if (AgentHolder.isRunning) AgentHolder.networkChanged() else startNode()
        }
    }

    /** Pause before the next start attempt; touched only on [worker]. */
    private var startRetryMs = START_RETRY_FIRST_MS
    private val retryStart = Runnable { postWorker { startNode() } }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        destroyed = false
        isAlive = true
        sessionGen = AgentHolder.nextGeneration()
        worker = Executors.newSingleThreadExecutor { r -> Thread(r, "qspace-service") }
        lastText = getString(R.string.qspace_notification_starting)
        NotificationManagerCompat.from(this).createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL_ID, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName(getString(R.string.qspace_channel_name))
                .setDescription(getString(R.string.qspace_channel_description))
                .setShowBadge(false)
                .build(),
        )
        AgentHolder.addListener(onEvent)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android requires startForeground soon after startForegroundService,
        // even when we are about to stop again.
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), FGS_TYPE)
        } catch (e: Exception) {
            Log.e(TAG, "startForeground refused", e)
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent?.action) {
            ACTION_STOP -> {
                AgentHolder.setEnabled(this, false)
                WatchdogWorker.cancel(this)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_PAUSE -> postWorker { command { AgentHolder.withNode(this) { it.pause() } } }
            ACTION_RESUME -> postWorker { command { AgentHolder.withNode(this) { it.resume() } } }
            else -> {
                // ACTION_START, or a null intent when the system restarts us.
                if (!AgentHolder.shouldRun(this)) {
                    Log.i(TAG, "not starting: disabled, unregistered or unavailable")
                    stopSelf()
                    return START_NOT_STICKY
                }
                acquireMulticastLock()
                registerNetworkCallback()
                postWorker { startNode() }
            }
        }
        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // connectedDevice has no time limit today; if a future Android adds
        // one, stop unconditionally instead of stopSelf(startId) so a newer
        // startId cannot prevent teardown and trigger ForegroundServiceDidNotStopInTimeException.
        Log.w(TAG, "foreground service timeout for type $fgsType")
        releaseTransferLocks()
        stopSelf()
    }

    override fun onDestroy() {
        destroyed = true
        isAlive = false
        AgentHolder.removeListener(onEvent)
        unregisterNetworkCallback()
        main.removeCallbacks(networkChanged)
        main.removeCallbacks(retryStart)
        main.removeCallbacks(releaseTransferLocksTimeout)
        releaseTransferLocks()
        releaseMulticastLock()
        // Serialized and generation-guarded in AgentHolder so a rapid
        // stop -> start never lets this teardown stop the new service's node.
        AgentHolder.stopNodeAsyncIfGeneration(sessionGen)
        worker.shutdown()
        super.onDestroy()
    }

    private fun postWorker(block: () -> Unit) {
        if (destroyed) return
        try {
            worker.execute {
                if (destroyed) return@execute
                block()
            }
        } catch (_: RejectedExecutionException) {
            // Service is tearing down; ignore trailing callbacks safely.
        }
    }

    /**
     * Starts the node on [worker]. Right after boot the network, or the hub,
     * is often not there yet: the service stays up (so the watchdog leaves it
     * alone), and the node is tried again with a growing pause and whenever
     * the network changes.
     */
    private fun startNode() {
        main.removeCallbacks(retryStart)
        if (!AgentHolder.isRunning && AgentHolder.shouldRun(this)) {
            acquireTransferLocks()
            try {
                AgentHolder.startNode(this)
                startRetryMs = START_RETRY_FIRST_MS
            } catch (e: Exception) {
                releaseTransferLocks()
                Log.e(TAG, "node failed to start, next try in ${startRetryMs / 1000} s", e)
                if (!destroyed) {
                    main.postDelayed(retryStart, startRetryMs)
                }
                startRetryMs = (startRetryMs * 2).coerceAtMost(START_RETRY_MAX_MS)
            }
        }
        refreshNotification()
    }

    private fun command(block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            Log.w(TAG, "command failed", e)
        }
        refreshNotification()
    }

    /** Runs on [worker]: reading the status touches SQLite. */
    private fun refreshNotification() {
        if (destroyed) return
        var text: String
        paused = false
        var transferActive = false
        try {
            val status = if (AgentHolder.isRunning) AgentHolder.withNode(this) { it.status() } else null
            text = when {
                status == null -> AgentHolder.lastError?.let { getString(R.string.qspace_notification_error, it) }
                    ?: getString(R.string.qspace_notification_starting)
                status.optBoolean("paused") -> {
                    paused = true
                    getString(R.string.qspace_notification_paused)
                }
                else -> {
                    val dlQueue = status.optLong("downloadQueueLen")
                    val pendingDl = status.optLong("pendingDownloadFiles")
                    val pendingUl = status.optLong("pendingUploadFiles")
                    val activeUl = status.optJSONArray("uploadActiveFiles")?.length() ?: 0
                    transferActive = dlQueue > 0 || pendingDl > 0 || pendingUl > 0 || activeUl > 0
                    getString(
                        R.string.qspace_notification_running,
                        status.optLong("synced"),
                        status.optLong("files"),
                    )
                }
            }
        } catch (e: Exception) {
            text = getString(R.string.qspace_notification_error, e.message ?: "")
        }

        if (transferActive && !paused) {
            acquireTransferLocks()
        } else {
            releaseTransferLocks()
        }

        lastText = text
        // Without POST_NOTIFICATIONS the service still runs; the notification
        // is only hidden from the shade.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, buildNotification())
        }
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val toggle = if (paused) {
            NotificationCompat.Action(0, getString(R.string.qspace_action_resume), serviceIntent(ACTION_RESUME, 2))
        } else {
            NotificationCompat.Action(0, getString(R.string.qspace_action_pause), serviceIntent(ACTION_PAUSE, 1))
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle(getString(R.string.qspace_notification_title))
            .setContentText(lastText)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(toggle)
            .addAction(0, getString(R.string.qspace_action_stop), serviceIntent(ACTION_STOP, 3))
            .build()
    }

    private fun serviceIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, QSpaceAgentService::class.java).setAction(action)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PendingIntent.getForegroundService(this, requestCode, intent, flags)
        } else {
            PendingIntent.getService(this, requestCode, intent, flags)
        }
    }

    private fun acquireMulticastLock() {
        if (multicastLock != null) return
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        // iroh finds the user's devices on the local network over mDNS; without
        // the lock many phones drop multicast packets while the screen is off.
        multicastLock = wifi.createMulticastLock("qspace-mdns").apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    private fun releaseMulticastLock() {
        multicastLock?.let { if (it.isHeld) it.release() }
        multicastLock = null
    }

    /**
     * Holds a bounded PARTIAL_WAKE_LOCK + WifiLock only while sync transfers
     * are active, preventing Doze from stalling mid-blob downloads/uploads.
     */
    @SuppressLint("WakelockTimeout")
    private fun acquireTransferLocks() {
        synchronized(lockGuard) {
            if (destroyed) return
            if (transferWakeLock == null) {
                transferWakeLock = (getSystemService(Context.POWER_SERVICE) as? PowerManager)
                    ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qcanva:qspace-sync")
                    ?.apply { setReferenceCounted(false) }
            }
            try {
                transferWakeLock?.acquire(TRANSFER_WAKELOCK_TIMEOUT_MS)
            } catch (e: Exception) {
                Log.w(TAG, "cannot acquire transfer wake lock", e)
            }
            if (transferWifiLock == null) {
                @Suppress("DEPRECATION")
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    WifiManager.WIFI_MODE_FULL
                }
                transferWifiLock = (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)
                    ?.createWifiLock(mode, "qcanva:qspace-sync")
                    ?.apply { setReferenceCounted(false) }
            }
            try {
                if (transferWifiLock?.isHeld == false) transferWifiLock?.acquire()
            } catch (e: Exception) {
                Log.w(TAG, "cannot acquire transfer wifi lock", e)
            }
            main.removeCallbacks(releaseTransferLocksTimeout)
            main.postDelayed(releaseTransferLocksTimeout, TRANSFER_WAKELOCK_TIMEOUT_MS)
        }
    }

    private fun releaseTransferLocks() {
        synchronized(lockGuard) {
            main.removeCallbacks(releaseTransferLocksTimeout)
            try { transferWakeLock?.let { if (it.isHeld) it.release() } } catch (_: Exception) {}
            try { transferWifiLock?.let { if (it.isHeld) it.release() } } catch (_: Exception) {}
        }
    }

    private fun registerNetworkCallback() {
        if (networkCallback != null) return
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        // Seed initial fingerprint from the current active network (or offline
        // sentinel when booting without network so the first onAvailable triggers).
        val active = cm.activeNetwork
        if (active != null) {
            val caps = cm.getNetworkCapabilities(active)
            val lp = cm.getLinkProperties(active)
            networkFilter.seed(
                networkHandle = active.networkHandle,
                transports = caps?.let(::transportMask) ?: 0,
                validated = caps?.let(::isValidatedInternet) ?: false,
                interfaceName = lp?.interfaceName,
                addresses = lp?.let(::linkAddressList) ?: emptyList(),
            )
        } else {
            networkFilter.seed(
                networkHandle = -1L,
                transports = 0,
                validated = false,
                interfaceName = null,
                addresses = emptyList(),
            )
        }
        // Native code does not see Wi-Fi <-> mobile switches; iroh needs to be
        // told when the network handle, transport, validation, or IP addresses
        // actually change — NOT on every Samsung One UI RSSI/bandwidth tick.
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (networkFilter.onAvailable(network.networkHandle)) {
                    scheduleNetworkChanged()
                }
            }

            override fun onLost(network: Network) {
                if (networkFilter.onLost(network.networkHandle)) {
                    scheduleNetworkChanged()
                }
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                if (networkFilter.onCapabilitiesChanged(
                        network.networkHandle,
                        transportMask(caps),
                        isValidatedInternet(caps),
                    )
                ) {
                    scheduleNetworkChanged()
                }
            }

            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                if (networkFilter.onLinkPropertiesChanged(
                        network.networkHandle,
                        linkProperties.interfaceName,
                        linkAddressList(linkProperties),
                    )
                ) {
                    scheduleNetworkChanged()
                }
            }
        }
        try {
            cm.registerDefaultNetworkCallback(callback)
            networkCallback = callback
        } catch (e: RuntimeException) {
            Log.w(TAG, "cannot watch the network", e)
        }
    }

    private fun unregisterNetworkCallback() {
        val callback = networkCallback ?: return
        networkCallback = null
        try {
            getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(callback)
        } catch (e: RuntimeException) {
            Log.w(TAG, "unregisterNetworkCallback failed", e)
        }
    }

    private fun transportMask(caps: NetworkCapabilities): Int {
        var mask = 0
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) mask = mask or NetworkChangeFilter.TRANSPORT_WIFI
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) mask = mask or NetworkChangeFilter.TRANSPORT_CELLULAR
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) mask = mask or NetworkChangeFilter.TRANSPORT_ETHERNET
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) mask = mask or NetworkChangeFilter.TRANSPORT_VPN
        return mask
    }

    private fun isValidatedInternet(caps: NetworkCapabilities): Boolean =
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)

    private fun linkAddressList(lp: LinkProperties): List<String> =
        lp.linkAddresses.mapNotNull { it.address?.hostAddress }.sorted()

    private fun scheduleNetworkChanged() {
        if (destroyed) return
        main.removeCallbacks(networkChanged)
        main.postDelayed(networkChanged, NETWORK_DEBOUNCE_MS)
    }
}
