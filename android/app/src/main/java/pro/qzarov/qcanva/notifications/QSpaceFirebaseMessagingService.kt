package pro.qzarov.qcanva.notifications

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Receives FCM data-only messages and token rotations from the Q Space Hub.
 */
class QSpaceFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        if (token.isBlank()) return
        val store = NotificationSessionStore.forContext(applicationContext)
        store.saveFcmToken(token)
        QSpaceNotificationsPlugin.emitFcmTokenUpdated(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        if (data.isEmpty()) return

        val payload = NotificationPayload.fromFcmData(data) ?: return
        val store = NotificationSessionStore.forContext(applicationContext)
        if (store.readActiveSession() == null) return

        if (!store.markNotificationPosted(payload.notificationId)) {
            return
        }
        NotificationPoster.post(applicationContext, payload)
    }
}
