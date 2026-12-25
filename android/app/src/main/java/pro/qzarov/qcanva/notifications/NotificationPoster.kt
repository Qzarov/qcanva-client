package pro.qzarov.qcanva.notifications

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import pro.qzarov.qcanva.MainActivity
import pro.qzarov.qcanva.R

object NotificationPoster {
    private const val TAG = "QSpaceNotifPoster"

    const val CHANNEL_ID = "qspace_invites"
    const val CHANNEL_NAME = "Приглашения и доступ"
    const val NOTIFICATION_TAG = "qspace_invite"

    const val EXTRA_QS_NOTIF_ID = "pro.qzarov.qcanva.EXTRA_QS_NOTIF_ID"
    const val EXTRA_QS_NOTIF_ROUTE = "pro.qzarov.qcanva.EXTRA_QS_NOTIF_ROUTE"
    const val EXTRA_QS_NOTIF_ACTION = "pro.qzarov.qcanva.EXTRA_QS_NOTIF_ACTION"
    const val ACTION_NOTIFICATION_ACT = "pro.qzarov.qcanva.ACTION_NOTIFICATION_ACT"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Приглашения, совместный доступ и запросы в Q Space"
        }
        manager.createNotificationChannel(channel)
    }

    fun notificationIntId(notificationId: String): Int = notificationId.hashCode()

    fun post(context: Context, payload: NotificationPayload): Boolean {
        val appContext = context.applicationContext
        if (!canPostNotifications(appContext)) {
            return false
        }
        ensureChannel(appContext)

        val presentation = NotificationPayload.formatPresentation(payload)
        val pendingFlags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

        val contentIntent = buildOpenActivityIntent(appContext, payload.notificationId, presentation.route)
        val contentPendingIntent = PendingIntent.getActivity(
            appContext,
            requestCode(payload.notificationId, 0),
            contentIntent,
            pendingFlags,
        )

        val builder = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_qspace)
            .setContentTitle(presentation.title)
            .setContentText(presentation.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(presentation.body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent)

        presentation.actions.forEachIndexed { index, spec ->
            val actionPendingIntent = if (spec.isOpen || spec.action == null) {
                val openIntent = buildOpenActivityIntent(appContext, payload.notificationId, presentation.route)
                PendingIntent.getActivity(
                    appContext,
                    requestCode(payload.notificationId, index + 1),
                    openIntent,
                    pendingFlags,
                )
            } else {
                val actIntent = Intent(appContext, NotificationActionReceiver::class.java).apply {
                    action = ACTION_NOTIFICATION_ACT
                    putExtra(EXTRA_QS_NOTIF_ID, payload.notificationId)
                    putExtra(EXTRA_QS_NOTIF_ACTION, spec.action)
                }
                PendingIntent.getBroadcast(
                    appContext,
                    requestCode(payload.notificationId, index + 1),
                    actIntent,
                    pendingFlags,
                )
            }
            builder.addAction(NotificationCompat.Action.Builder(0, spec.label, actionPendingIntent).build())
        }

        return try {
            NotificationManagerCompat.from(appContext).notify(
                NOTIFICATION_TAG,
                notificationIntId(payload.notificationId),
                builder.build(),
            )
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "Notification post rejected by permission check", e)
            false
        }
    }

    /** The posted notification stays, with its buttons, and its text becomes [reason]. */
    fun showRefusal(context: Context, notificationId: String, reason: String) {
        val appContext = context.applicationContext
        if (!canPostNotifications(appContext)) return
        val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
        val id = notificationIntId(notificationId)
        try {
            val posted = manager.activeNotifications
                .firstOrNull { it.tag == NOTIFICATION_TAG && it.id == id } ?: return
            val updated = Notification.Builder.recoverBuilder(appContext, posted.notification)
                .setContentText(reason)
                .setStyle(Notification.BigTextStyle().bigText(reason))
                .setOnlyAlertOnce(true)
                .build()
            manager.notify(NOTIFICATION_TAG, id, updated)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to show why the action was refused", e)
        }
    }

    fun cancel(context: Context, notificationId: String) {
        NotificationManagerCompat.from(context.applicationContext)
            .cancel(NOTIFICATION_TAG, notificationIntId(notificationId))
    }

    fun cancelAll(context: Context, knownIds: Collection<String> = emptyList()) {
        val appContext = context.applicationContext
        val compat = NotificationManagerCompat.from(appContext)
        for (id in knownIds) {
            compat.cancel(NOTIFICATION_TAG, notificationIntId(id))
        }
        val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
        try {
            for (sbn in manager.activeNotifications) {
                if (sbn.tag == NOTIFICATION_TAG) {
                    compat.cancel(NOTIFICATION_TAG, sbn.id)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to enumerate active notifications", e)
        }
    }

    private fun buildOpenActivityIntent(
        context: Context,
        notificationId: String,
        route: String,
    ): Intent {
        return Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_QS_NOTIF_ID, notificationId)
            putExtra(EXTRA_QS_NOTIF_ROUTE, NotificationPayload.sanitizeRoute(route))
        }
    }

    private fun canPostNotifications(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    private fun requestCode(notificationId: String, slot: Int): Int {
        return notificationId.hashCode() * 31 + slot
    }
}
