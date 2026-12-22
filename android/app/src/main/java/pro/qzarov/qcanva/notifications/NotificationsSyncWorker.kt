package pro.qzarov.qcanva.notifications

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Periodic background fallback that polls unread notifications from the Hub when
 * FCM / google-services.json is absent or unavailable on the device.
 */
class NotificationsSyncWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    override fun doWork(): Result {
        val context = applicationContext
        val store = NotificationSessionStore.forContext(context)
        val session = store.readActiveSession()
        if (session == null) {
            cancel(context)
            return Result.success()
        }

        val endpoint = URL("${session.hubBaseUrl}/api/notifications?unreadOnly=1&limit=15")
        val connection = try {
            (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                instanceFollowRedirects = false
                setRequestProperty("Authorization", "Bearer ${session.authToken}")
                setRequestProperty("Accept", "application/json")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to open notifications sync connection", e)
            return Result.retry()
        }

        return try {
            val status = connection.responseCode
            when {
                status == 401 -> {
                    store.clearAuthToken()
                    cancel(context)
                    Result.success()
                }
                status in 500..599 -> Result.retry()
                status !in 200..299 -> Result.success()
                else -> {
                    val body = connection.inputStream.use { readBoundedUtf8(it, MAX_RESPONSE_BYTES) }
                    val items = NotificationPayload.parseApiListResponse(body)
                    for (item in items) {
                        if (!NotificationPayload.shouldPostFromSync(item)) continue
                        if (store.markNotificationPosted(item.notificationId)) {
                            NotificationPoster.post(context, item)
                        }
                    }
                    Result.success()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Notifications sync poll failed", e)
            Result.retry()
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        private const val TAG = "QSpaceNotifSync"
        private const val WORK_NAME = "qspace-notifications-sync"
        private const val CONNECT_TIMEOUT_MS = 8_000
        private const val READ_TIMEOUT_MS = 10_000
        private const val MAX_RESPONSE_BYTES = 256 * 1024

        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequest.Builder(
                NotificationsSyncWorker::class.java,
                15,
                TimeUnit.MINUTES,
            )
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
        }

        private fun readBoundedUtf8(stream: InputStream, maxBytes: Int): String {
            val buffer = ByteArray(4096)
            val out = ByteArrayOutputStream()
            var total = 0
            while (total < maxBytes) {
                val read = stream.read(buffer, 0, minOf(buffer.size, maxBytes - total))
                if (read <= 0) break
                out.write(buffer, 0, read)
                total += read
            }
            return out.toString(Charsets.UTF_8.name())
        }
    }
}
