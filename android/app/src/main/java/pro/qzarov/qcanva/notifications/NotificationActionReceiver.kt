package pro.qzarov.qcanva.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONException
import org.json.JSONObject
import pro.qzarov.qcanva.R
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Handles inline notification action taps (accept / decline / approve_request / decline_request)
 * headlessly in the background without launching the UI.
 */
class NotificationActionReceiver : BroadcastReceiver() {

    enum class ActionOutcome {
        COMPLETED,
        ALREADY_RESOLVED,
        UNAUTHORIZED,
        FAILED,
        /** A folder rule forbids it: the request is still pending and the notification says why. */
        REFUSED,
    }

    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent == null) return

        val notificationId = intent.getStringExtra(NotificationPoster.EXTRA_QS_NOTIF_ID)?.trim()
        val action = intent.getStringExtra(NotificationPoster.EXTRA_QS_NOTIF_ACTION)?.trim()
        if (!NotificationPayload.isValidNotificationId(notificationId) ||
            !NotificationPayload.isValidAction(action)
        ) {
            Log.w(TAG, "Ignoring notification action with invalid parameters")
            return
        }

        val pendingResult = goAsync()
        val appContext = context.applicationContext
        val validId = notificationId!!
        val validAction = action!!

        try {
            executor.execute {
                try {
                    executeAction(appContext, validId, validAction)
                } catch (e: Exception) {
                    Log.w(TAG, "Headless notification action failed", e)
                } finally {
                    pendingResult.finish()
                }
            }
        } catch (e: RejectedExecutionException) {
            Log.w(TAG, "Notification action executor rejected task", e)
            pendingResult.finish()
        }
    }

    private fun executeAction(context: Context, notificationId: String, action: String) {
        val store = NotificationSessionStore.forContext(context)
        val session = store.readActiveSession() ?: return

        val endpoint = URL("${session.hubBaseUrl}/api/notifications/$notificationId/act")
        val connection = (endpoint.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = false
            doOutput = true
            setRequestProperty("Authorization", "Bearer ${session.authToken}")
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Accept", "application/json")
        }

        try {
            val payloadBytes = JSONObject()
                .put("action", action)
                .toString()
                .toByteArray(Charsets.UTF_8)
            connection.outputStream.use { out ->
                out.write(payloadBytes)
                out.flush()
            }

            val status = connection.responseCode
            val errorBody = if (status == 409) readErrorBody(connection) else null
            when (classifyActionResponse(status, errorBody)) {
                ActionOutcome.COMPLETED,
                ActionOutcome.ALREADY_RESOLVED,
                -> {
                    NotificationPoster.cancel(context, notificationId)
                    QSpaceNotificationsPlugin.emitActionCompleted(notificationId, action)
                }

                ActionOutcome.UNAUTHORIZED -> {
                    store.clearAuthToken()
                    NotificationsSyncWorker.cancel(context)
                }

                ActionOutcome.REFUSED -> {
                    refusalReason(errorBody)?.let {
                        NotificationPoster.showRefusal(context, notificationId, context.getString(it))
                    }
                }

                ActionOutcome.FAILED -> {
                    Log.w(TAG, "Notification action returned HTTP $status")
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        private const val TAG = "QSpaceNotifAction"
        private const val CONNECT_TIMEOUT_MS = 8_000
        private const val READ_TIMEOUT_MS = 10_000

        private val executor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "QSpaceNotif-Act").apply { isDaemon = true }
        }

        /** The sentence for a folder rule's `code`; null for any other or unreadable answer. */
        fun refusalReason(body: String?): Int? {
            val code = try {
                JSONObject(body ?: return null).optString("code")
            } catch (e: JSONException) {
                return null
            }
            return when (code) {
                "hub_rule_active" -> R.string.notification_refusal_rule_active
                "folder_shared" -> R.string.notification_refusal_folder_shared
                else -> null
            }
        }

        private fun readErrorBody(connection: HttpURLConnection): String? = try {
            connection.errorStream?.bufferedReader()?.use { it.readText() }
        } catch (e: IOException) {
            null
        }

        fun classifyActionResponse(httpStatus: Int, body: String? = null): ActionOutcome = when {
            httpStatus in 200..299 -> ActionOutcome.COMPLETED
            httpStatus == 409 && refusalReason(body) != null -> ActionOutcome.REFUSED
            httpStatus == 404 || httpStatus == 409 -> ActionOutcome.ALREADY_RESOLVED
            httpStatus == 401 -> ActionOutcome.UNAUTHORIZED
            else -> ActionOutcome.FAILED
        }
    }
}
