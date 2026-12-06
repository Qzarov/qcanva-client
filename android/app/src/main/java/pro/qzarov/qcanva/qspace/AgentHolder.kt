package pro.qzarov.qcanva.qspace

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

/**
 * Process-wide owner of the storage node. The foreground service starts and
 * stops it; the Capacitor plugin sends commands and listens to events while
 * the WebView is alive. Both run in the same process, so no binding is needed.
 *
 * All methods except the cheap getters block: call them off the main thread.
 */
object AgentHolder {
    private const val TAG = "QSpaceAgent"
    private const val PREFS = "qspace_agent"
    private const val KEY_ENABLED = "enabled"
    private const val CONFIG_FILE = "config.json"
    private const val LEGACY_CONFIG_FILE = "device.json"
    private const val PROGRESS_INTERVAL_MS = 250L

    /** The node needs all-files access (MANAGE_EXTERNAL_STORAGE), which Android 11 introduced. */
    const val MIN_SDK = Build.VERSION_CODES.R

    const val DEVICE_KIND = "phone"

    enum class Availability(val wire: String) {
        AVAILABLE("available"),
        ANDROID_TOO_OLD("android_too_old"),
        NOT_BUNDLED("not_bundled"),
        LIBRARY_MISSING("library_missing"),
    }

    private val backend: QSpaceBackend? by lazy { NativeBackendFactory.create() }

    // Serializes register / start / stop / close so slow network or thread-join
    // calls never race each other while never blocking read-only commands
    // (status, syncNow, retrySync, etc.) on the node handle.
    private val lifecycleLock = Any()

    // Held in read mode while invoking methods on [node], and in write mode
    // ONLY for microsecond swaps of [node] and final [close()] after workers
    // have already stopped.
    private val rw = ReentrantReadWriteLock()

    // Dedicated single-thread executor for serialized async stop on Service
    // teardown, guarded by [generation] so a rapid stop->start never lets an
    // old Service instance tear down a freshly started node.
    private val lifecycleExecutor: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "qspace-lifecycle").apply { isDaemon = true }
    }
    private val generation = AtomicLong(0L)

    @Volatile
    private var node: QSpaceNodeHandle? = null

    @Volatile
    var isRunning = false
        private set

    @Volatile
    var lastError: String? = null
        private set

    @Volatile
    private var appForeground = false

    private val listeners = CopyOnWriteArraySet<(JSONObject) -> Unit>()

    // Rust calls the listener on its own threads, sometimes holding a lock;
    // events are handed over here and delivered from one thread in order.
    private val events: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "qspace-events").apply { isDaemon = true }
    }

    @Volatile
    private var lastProgressAt = 0L

    fun nextGeneration(): Long = generation.incrementAndGet()

    fun currentGeneration(): Long = generation.get()

    fun availability(context: Context): Availability = when {
        Build.VERSION.SDK_INT < MIN_SDK -> Availability.ANDROID_TOO_OLD
        backend == null -> Availability.NOT_BUNDLED
        !QSpaceNative.ensureLoaded(context) -> Availability.LIBRARY_MISSING
        else -> Availability.AVAILABLE
    }

    fun isAvailable(context: Context) = availability(context) == Availability.AVAILABLE

    fun configDir(context: Context) = File(context.filesDir, "qspace")

    /**
     * The node writes its identity to config.json. Builds before qspace-agent
     * 18fb059 named it device.json; such an install is renamed once so the
     * phone stays registered after an update.
     */
    fun isRegistered(context: Context): Boolean {
        val dir = configDir(context)
        val config = File(dir, CONFIG_FILE)
        val legacy = File(dir, LEGACY_CONFIG_FILE)
        if (!config.isFile && legacy.isFile && !legacy.renameTo(config)) {
            Log.w(TAG, "could not rename $LEGACY_CONFIG_FILE to $CONFIG_FILE")
        }
        return config.isFile
    }

    fun isEnabled(context: Context) = prefs(context).getBoolean(KEY_ENABLED, false)

    fun setEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply()
    }

    /** The user turned the node on and it can run here. */
    fun shouldRun(context: Context) =
        isEnabled(context) && isRegistered(context) && isAvailable(context)

    fun addListener(listener: (JSONObject) -> Unit) {
        listeners.add(listener)
    }

    fun removeListener(listener: (JSONObject) -> Unit) {
        listeners.remove(listener)
    }

    fun register(context: Context, hubUrl: String, userToken: String, root: String, name: String): JSONObject {
        val b = requireBackend(context)
        synchronized(lifecycleLock) {
            if (isRunning) {
                throw QSpaceException("ALREADY_RUNNING", "Stop the storage node before registering again")
            }
            closeNodeHandle()
            val dir = configDir(context).apply { mkdirs() }
            return b.register(hubUrl, userToken, root, name, DEVICE_KIND, dir.path)
        }
    }

    /** Runs [block] on the open node, opening it if needed (without starting sync). */
    fun <T> withNode(context: Context, block: (QSpaceNodeHandle) -> T): T {
        if (node == null) {
            synchronized(lifecycleLock) {
                ensureOpenLocked(context)
            }
        }
        rw.read {
            val n = node ?: throw QSpaceException("NOT_OPEN", "The storage node was just stopped, try again")
            return block(n)
        }
    }

    fun startNode(context: Context) {
        var shouldDispatchState = false
        synchronized(lifecycleLock) {
            if (isRunning) return
            val n = ensureOpenLocked(context)
            // Mark running BEFORE n.start() so an immediate NodeEvent.Stopped
            // emitted on the spawned Rust thread cannot be overwritten back to
            // isRunning = true / lastError = null after start() returns.
            isRunning = true
            lastError = null
            try {
                // Run start() outside rw.write so concurrent status()/snapshot()
                // calls do not freeze while iroh or disk init runs.
                rw.read {
                    n.setAppForeground(appForeground)
                    n.start(::dispatch)
                }
                shouldDispatchState = true
            } catch (e: Exception) {
                lastError = e.message
                isRunning = false
                // A failed start can leave the node half set up; the next
                // attempt begins from a fresh node handle.
                try {
                    n.stop()
                } catch (_: Exception) {
                }
                closeNodeHandle()
                dispatchState()
                throw e
            }
        }
        if (shouldDispatchState) dispatchState()
    }

    /** Stops sync and closes the node, which also shuts iroh down. */
    fun stopNode() {
        synchronized(lifecycleLock) {
            stopNodeLocked()
        }
        dispatchState()
    }

    /**
     * Queues a stop on the serialized lifecycle executor only if no newer
     * [QSpaceAgentService] generation has started since [expectedGen].
     */
    fun stopNodeAsyncIfGeneration(expectedGen: Long) {
        lifecycleExecutor.execute {
            var stopped = false
            synchronized(lifecycleLock) {
                if (generation.get() != expectedGen) return@execute
                stopNodeLocked()
                stopped = true
            }
            if (stopped) dispatchState()
        }
    }

    fun networkChanged() {
        rw.read {
            if (!isRunning) return
            try {
                node?.networkChanged()
            } catch (e: Exception) {
                Log.w(TAG, "network_changed failed", e)
            }
        }
    }

    fun retrySync(context: Context) {
        withNode(context) { it.retrySync() }
    }

    /**
     * Tells the native node whether the Android UI is in the foreground so it
     * can adapt its hub polling cadence. Never opens a closed node on its own.
     */
    fun setAppForeground(foreground: Boolean) {
        appForeground = foreground
        rw.read {
            val n = node ?: return
            try {
                n.setAppForeground(foreground)
            } catch (e: Exception) {
                Log.w(TAG, "set_app_foreground failed", e)
            }
        }
    }

    /** Everything the UI needs in one object; the node part only when it is open or enabled. */
    fun snapshot(context: Context): JSONObject {
        val availability = availability(context)
        val registered = isRegistered(context)
        val enabled = isEnabled(context)
        val out = JSONObject()
            .put("available", availability == Availability.AVAILABLE)
            .put("availability", availability.wire)
            .put("registered", registered)
            .put("enabled", enabled)
            .put("running", isRunning)
            .put("lastError", lastError ?: JSONObject.NULL)
        // Do not open the node (which spins up a Tokio runtime) when the user
        // has switched the storage node off and no handle is currently open.
        if (availability == Availability.AVAILABLE && registered && (node != null || enabled)) {
            try {
                out.put("node", withNode(context) { it.status() })
            } catch (e: QSpaceException) {
                out.put("nodeError", e.message)
            }
        }
        return out
    }

    private fun stopNodeLocked() {
        val n = node
        isRunning = false
        if (n != null) {
            // Stop worker threads unconditionally (idempotent in Rust) even if
            // NodeEvent.Stopped already flipped isRunning=false, outside rw.write
            // so status() never deadlocks or freezes while workers unwind.
            try {
                n.stop()
            } catch (e: Exception) {
                Log.w(TAG, "stop failed", e)
            }
        }
        closeNodeHandle()
    }

    private fun requireBackend(context: Context): QSpaceBackend {
        val availability = availability(context)
        if (availability != Availability.AVAILABLE) {
            throw QSpaceException("NOT_AVAILABLE", "Q Space storage node is not available: ${availability.wire}")
        }
        return backend!!
    }

    private fun ensureOpenLocked(context: Context): QSpaceNodeHandle {
        node?.let { return it }
        val b = requireBackend(context)
        if (!isRegistered(context)) {
            throw QSpaceException("NOT_REGISTERED", "This phone is not registered as a storage device")
        }
        val opened = b.open(configDir(context).path)
        rw.write {
            node = opened
        }
        return opened
    }

    private fun closeNodeHandle() {
        val n = rw.write {
            val current = node
            node = null
            current
        } ?: return
        try {
            n.close()
        } catch (e: Exception) {
            Log.w(TAG, "close failed", e)
        }
    }

    private fun dispatch(event: JSONObject) {
        when (event.optString("type")) {
            "downloadProgress", "uploadProgress" -> {
                val now = SystemClock.elapsedRealtime()
                val total = event.optLong("totalBytes")
                val finished = total > 0 && event.optLong("doneBytes") >= total
                if (!finished && now - lastProgressAt < PROGRESS_INTERVAL_MS) return
                lastProgressAt = now
            }
            "error" -> {
                val message = if (event.isNull("message")) null else event.optString("message").takeIf { it.isNotBlank() }
                if (message != null) lastError = message
            }
            "stopped" -> {
                isRunning = false
                val reason = if (event.isNull("reason")) null else event.optString("reason").takeIf { it.isNotBlank() }
                if (reason != null) lastError = reason
            }
        }
        events.execute {
            for (listener in listeners) {
                try {
                    listener(event)
                } catch (e: Exception) {
                    Log.w(TAG, "event listener failed", e)
                }
            }
        }
        if (event.optString("type") == "stopped") {
            dispatchState()
        }
    }

    private fun dispatchState() {
        dispatch(
            JSONObject()
                .put("type", "state")
                .put("running", isRunning)
                .put("error", lastError ?: JSONObject.NULL),
        )
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
