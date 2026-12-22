package pro.qzarov.qcanva.notifications

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Capacitor bridge for native Android actionable notifications:
 * - Syncs encrypted session credentials for headless actions & WorkManager fallback polling
 * - Safely fetches FCM token only when FirebaseApp is initialized (works without google-services.json)
 * - Captures cold-start and warm-start notification deep-link intents
 * - Emits live `notificationOpen`, `notificationActed`, and `fcmTokenUpdated` events to JS
 */
@CapacitorPlugin(
    name = "QSpaceNotifications",
    permissions = [
        Permission(
            alias = QSpaceNotificationsPlugin.NOTIFICATIONS_ALIAS,
            strings = [Manifest.permission.POST_NOTIFICATIONS],
        ),
    ],
)
class QSpaceNotificationsPlugin : Plugin() {

    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "QSpaceNotif-Plugin").apply { isDaemon = true }
    }

    @Volatile
    private var lastHandledIntentIdentity: Int = 0

    override fun load() {
        super.load()
        activeInstance = this
        processNotificationIntent(activity?.intent)
    }

    override fun handleOnNewIntent(intent: Intent?) {
        super.handleOnNewIntent(intent)
        processNotificationIntent(intent)
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        if (activeInstance === this) {
            activeInstance = null
        }
        ioExecutor.shutdown()
    }

    @PluginMethod
    fun syncSession(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        val token = call.getString("token").orEmpty()
        val requestPermission = call.getBoolean("requestPermission") ?: false

        if (!enabled || token.isBlank()) {
            val appContext = context?.applicationContext
            if (appContext == null) {
                call.resolve(buildSyncResult("denied", null))
                return
            }
            submitIo(onRejected = { call.resolve(buildSyncResult(currentPermissionString(appContext), null)) }) {
                val store = NotificationSessionStore.forContext(appContext)
                val postedIds = store.getPostedNotificationIds()
                store.clearAll()
                NotificationsSyncWorker.cancel(appContext)
                NotificationPoster.cancelAll(appContext, postedIds)
                call.resolve(buildSyncResult(currentPermissionString(appContext), null))
            }
            return
        }

        if (requestPermission &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState(NOTIFICATIONS_ALIAS) != PermissionState.GRANTED
        ) {
            requestPermissionForAlias(NOTIFICATIONS_ALIAS, call, "syncSessionPermissionCallback")
            return
        }

        finishSyncSession(call)
    }

    @PermissionCallback
    fun syncSessionPermissionCallback(call: PluginCall) {
        finishSyncSession(call)
    }

    @PluginMethod
    fun clearSession(call: PluginCall) {
        val appContext = context?.applicationContext
        if (appContext == null) {
            call.resolve(JSObject().put("cleared", true))
            return
        }
        submitIo(onRejected = { call.resolve(JSObject().put("cleared", true)) }) {
            val store = NotificationSessionStore.forContext(appContext)
            val postedIds = store.getPostedNotificationIds()
            store.clearAll()
            NotificationsSyncWorker.cancel(appContext)
            NotificationPoster.cancelAll(appContext, postedIds)
            call.resolve(JSObject().put("cleared", true))
        }
    }

    @PluginMethod
    fun consumeLaunchTarget(call: PluginCall) {
        val appContext = context?.applicationContext
        if (appContext == null) {
            call.resolve(buildLaunchTargetResult(null, null))
            return
        }
        submitIo(onRejected = { call.resolve(buildLaunchTargetResult(null, null)) }) {
            val target = NotificationSessionStore.forContext(appContext).consumePendingDeepLink()
            call.resolve(buildLaunchTargetResult(target?.notificationId, target?.route))
        }
    }

    private fun finishSyncSession(call: PluginCall) {
        val appContext = context?.applicationContext
        if (appContext == null) {
            call.resolve(buildSyncResult("denied", null))
            return
        }
        val hubUrl = call.getString("hubUrl").orEmpty()
        val token = call.getString("token").orEmpty()
        val enabled = call.getBoolean("enabled") ?: false

        submitIo(onRejected = { call.resolve(buildSyncResult(currentPermissionString(appContext), null)) }) {
            val store = NotificationSessionStore.forContext(appContext)
            val saved = store.saveSession(hubUrl = hubUrl, authToken = token, enabled = enabled)
            val permission = currentPermissionString(appContext)
            if (!saved) {
                NotificationsSyncWorker.cancel(appContext)
                call.resolve(buildSyncResult(permission, null))
                return@submitIo
            }

            NotificationPoster.ensureChannel(appContext)
            NotificationsSyncWorker.schedule(appContext)

            val cachedToken = store.getFcmToken()
            if (!isFirebaseInitialized(appContext)) {
                call.resolve(buildSyncResult(permission, cachedToken))
                return@submitIo
            }

            try {
                FirebaseMessaging.getInstance().token.addOnCompleteListener(ioExecutor) { task ->
                    val resolvedToken = if (task.isSuccessful) {
                        task.result?.takeIf { it.isNotBlank() }?.also { store.saveFcmToken(it) }
                            ?: cachedToken
                    } else {
                        Log.w(TAG, "Failed to retrieve FCM token", task.exception)
                        cachedToken
                    }
                    call.resolve(buildSyncResult(currentPermissionString(appContext), resolvedToken))
                }
            } catch (t: Throwable) {
                Log.w(TAG, "FirebaseMessaging unavailable", t)
                call.resolve(buildSyncResult(permission, cachedToken))
            }
        }
    }

    private fun processNotificationIntent(intent: Intent?) {
        if (intent == null) return
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return

        val rawRoute = intent.getStringExtra(NotificationPoster.EXTRA_QS_NOTIF_ROUTE)
        val rawId = intent.getStringExtra(NotificationPoster.EXTRA_QS_NOTIF_ID)
        if (rawRoute.isNullOrBlank() && rawId.isNullOrBlank()) return

        val identity = System.identityHashCode(intent)
        if (identity == lastHandledIntentIdentity) return
        lastHandledIntentIdentity = identity

        val validId = rawId?.trim()?.takeIf { NotificationPayload.isValidNotificationId(it) }
        val safeRoute = NotificationPayload.sanitizeRoute(rawRoute)

        val appContext = context?.applicationContext ?: return
        if (validId != null) {
            NotificationPoster.cancel(appContext, validId)
        }

        if (hasListeners(EVENT_NOTIFICATION_OPEN)) {
            val payload = JSObject()
                .put("notificationId", validId ?: JSONObject.NULL)
                .put("route", safeRoute)
            try {
                notifyListeners(EVENT_NOTIFICATION_OPEN, payload, false)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to emit $EVENT_NOTIFICATION_OPEN", e)
            }
        } else {
            submitIo {
                NotificationSessionStore.forContext(appContext).savePendingDeepLink(validId, safeRoute)
            }
        }
    }

    private fun currentPermissionString(appContext: Context): String {
        val enabled = NotificationManagerCompat.from(appContext).areNotificationsEnabled()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return if (enabled) "granted" else "denied"
        }
        val granted = ContextCompat.checkSelfPermission(
            appContext,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            return if (enabled) "granted" else "denied"
        }
        return when (getPermissionState(NOTIFICATIONS_ALIAS)) {
            PermissionState.GRANTED -> if (enabled) "granted" else "denied"
            PermissionState.DENIED -> "denied"
            else -> "prompt"
        }
    }

    private fun isFirebaseInitialized(appContext: Context): Boolean {
        return try {
            FirebaseApp.getApps(appContext).isNotEmpty()
        } catch (_: Throwable) {
            false
        }
    }

    private fun buildSyncResult(permission: String, fcmToken: String?): JSObject {
        return JSObject()
            .put("supported", true)
            .put("permission", permission)
            .put("fcmToken", fcmToken ?: JSONObject.NULL)
    }

    private fun buildLaunchTargetResult(notificationId: String?, route: String?): JSObject {
        return JSObject()
            .put("notificationId", notificationId ?: JSONObject.NULL)
            .put("route", route ?: JSONObject.NULL)
    }

    private fun submitIo(onRejected: (() -> Unit)? = null, block: () -> Unit) {
        if (ioExecutor.isShutdown) {
            onRejected?.invoke()
            return
        }
        try {
            ioExecutor.execute(block)
        } catch (_: RejectedExecutionException) {
            onRejected?.invoke()
        }
    }

    private fun notifyActionCompletedInternal(notificationId: String, action: String) {
        if (!hasListeners(EVENT_NOTIFICATION_ACTED)) return
        val payload = JSObject()
            .put("notificationId", notificationId)
            .put("action", action)
        try {
            notifyListeners(EVENT_NOTIFICATION_ACTED, payload, false)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to emit $EVENT_NOTIFICATION_ACTED", e)
        }
    }

    private fun notifyFcmTokenUpdatedInternal(token: String) {
        if (!hasListeners(EVENT_FCM_TOKEN_UPDATED)) return
        val payload = JSObject().put("fcmToken", token)
        try {
            notifyListeners(EVENT_FCM_TOKEN_UPDATED, payload, false)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to emit $EVENT_FCM_TOKEN_UPDATED", e)
        }
    }

    companion object {
        private const val TAG = "QSpaceNotifPlugin"
        const val NOTIFICATIONS_ALIAS = "notifications"
        const val EVENT_NOTIFICATION_OPEN = "notificationOpen"
        const val EVENT_NOTIFICATION_ACTED = "notificationActed"
        const val EVENT_FCM_TOKEN_UPDATED = "fcmTokenUpdated"

        @Volatile
        private var activeInstance: QSpaceNotificationsPlugin? = null

        fun emitActionCompleted(notificationId: String, action: String) {
            activeInstance?.notifyActionCompletedInternal(notificationId, action)
        }

        fun emitFcmTokenUpdated(token: String) {
            activeInstance?.notifyFcmTokenUpdatedInternal(token)
        }
    }
}
