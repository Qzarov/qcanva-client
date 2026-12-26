package pro.qzarov.qcanva.notifications

import org.json.JSONArray
import org.json.JSONObject

data class NotificationPayload(
    val notificationId: String,
    val kind: String,
    val title: String,
    val actionState: String,
    val targetType: String,
    val targetId: String,
    val actorName: String,
    val actorHandle: String,
) {
    companion object {
        const val KIND_SHARE_INVITE = "share_invite"
        const val KIND_ACCESS_REQUEST_CREATED = "access_request_created"
        const val KIND_ACCESS_REQUEST_RESOLVED = "access_request_resolved"

        const val STATE_PENDING = "pending"
        const val STATE_ACCEPTED = "accepted"
        const val STATE_DECLINED = "declined"
        const val STATE_INFO = "info"

        const val ACTION_ACCEPT = "accept"
        const val ACTION_DECLINE = "decline"
        const val ACTION_APPROVE_REQUEST = "approve_request"
        const val ACTION_DECLINE_REQUEST = "decline_request"

        val VALID_KINDS: Set<String> = setOf(
            KIND_SHARE_INVITE,
            KIND_ACCESS_REQUEST_CREATED,
            KIND_ACCESS_REQUEST_RESOLVED,
        )

        val VALID_ACTIONS: Set<String> = setOf(
            ACTION_ACCEPT,
            ACTION_DECLINE,
            ACTION_APPROVE_REQUEST,
            ACTION_DECLINE_REQUEST,
        )

        private val UUID_REGEX = Regex(
            "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
        )

        fun isValidNotificationId(value: String?): Boolean {
            if (value == null || value.length != 36) return false
            return UUID_REGEX.matches(value)
        }

        fun isValidAction(value: String?): Boolean {
            return value != null && value in VALID_ACTIONS
        }

        fun sanitizeRoute(route: String?): String {
            val trimmed = route?.trim().orEmpty()
            if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.contains('\n') && !trimmed.contains('\r')) {
                return trimmed
            }
            return "/home"
        }

        fun fromFcmData(data: Map<String, String>): NotificationPayload? {
            val notificationId = data["notificationId"]?.trim() ?: return null
            if (!isValidNotificationId(notificationId)) return null

            val kind = (data["kind"] ?: data["type"])?.trim() ?: return null
            if (kind !in VALID_KINDS) return null

            val actionState = data["actionState"]?.trim()?.takeIf { it.isNotEmpty() } ?: STATE_INFO
            return NotificationPayload(
                notificationId = notificationId,
                kind = kind,
                title = data["title"]?.trim().orEmpty(),
                actionState = actionState,
                targetType = data["targetType"]?.trim().orEmpty(),
                targetId = data["targetId"]?.trim().orEmpty(),
                actorName = data["actorName"]?.trim().orEmpty(),
                actorHandle = data["actorHandle"]?.trim()?.removePrefix("@").orEmpty(),
            )
        }

        fun fromApiItem(item: JSONObject): NotificationPayload? {
            val notificationId = item.optCleanString("id").ifEmpty { item.optCleanString("notificationId") }
            if (!isValidNotificationId(notificationId)) return null

            val kind = item.optCleanString("kind").ifEmpty { item.optCleanString("type") }
            if (kind !in VALID_KINDS) return null

            val actor = item.optJSONObject("actor")
            val actorName = actor?.optCleanString("name")?.ifEmpty { item.optCleanString("actorName") }
                ?: item.optCleanString("actorName")
            val actorHandle = (actor?.optCleanString("handle")?.ifEmpty { item.optCleanString("actorHandle") }
                ?: item.optCleanString("actorHandle")).removePrefix("@")

            val actionState = item.optCleanString("actionState").ifEmpty { STATE_INFO }
            return NotificationPayload(
                notificationId = notificationId,
                kind = kind,
                title = item.optCleanString("title"),
                actionState = actionState,
                targetType = item.optCleanString("targetType"),
                targetId = item.optCleanString("targetId"),
                actorName = actorName,
                actorHandle = actorHandle,
            )
        }

        fun parseApiListResponse(rawJson: String): List<NotificationPayload> {
            val trimmed = rawJson.trim()
            if (trimmed.isEmpty()) return emptyList()
            val array: JSONArray = try {
                if (trimmed.startsWith("[")) {
                    JSONArray(trimmed)
                } else {
                    JSONObject(trimmed).optJSONArray("items") ?: return emptyList()
                }
            } catch (_: Exception) {
                return emptyList()
            }

            val result = ArrayList<NotificationPayload>(array.length())
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                fromApiItem(obj)?.let { result.add(it) }
            }
            return result
        }

        fun shouldPostFromSync(payload: NotificationPayload): Boolean {
            return payload.actionState == STATE_PENDING
        }

        fun formatPresentation(payload: NotificationPayload): NotificationPresentation {
            val actorLabel = when {
                payload.actorName.isNotBlank() -> payload.actorName.trim()
                payload.actorHandle.isNotBlank() -> "@${payload.actorHandle.trim().removePrefix("@")}"
                else -> ""
            }
            val safeTitle = payload.title.trim().ifEmpty { "Q Space" }

            return when (payload.kind) {
                KIND_SHARE_INVITE -> {
                    val title = if (actorLabel.isNotEmpty()) {
                        "$actorLabel: «$safeTitle»"
                    } else {
                        "Приглашение: «$safeTitle»"
                    }
                    val actions = if (payload.actionState == STATE_PENDING) {
                        listOf(
                            NotificationActionSpec(label = "Добавить к себе", action = ACTION_ACCEPT),
                            NotificationActionSpec(label = "Открыть", action = null, isOpen = true),
                            NotificationActionSpec(label = "Отклонить", action = ACTION_DECLINE),
                        )
                    } else {
                        emptyList()
                    }
                    NotificationPresentation(
                        title = title,
                        body = "Приглашение в Q Space",
                        route = "/shared",
                        actions = actions,
                    )
                }

                KIND_ACCESS_REQUEST_CREATED -> {
                    val title = if (actorLabel.isNotEmpty()) {
                        "$actorLabel: запрос доступа"
                    } else {
                        "Запрос доступа"
                    }
                    val actions = if (payload.actionState == STATE_PENDING) {
                        listOf(
                            NotificationActionSpec(label = "Разрешить", action = ACTION_APPROVE_REQUEST),
                            NotificationActionSpec(label = "Открыть", action = null, isOpen = true),
                            NotificationActionSpec(label = "Отклонить", action = ACTION_DECLINE_REQUEST),
                        )
                    } else {
                        emptyList()
                    }
                    NotificationPresentation(
                        title = title,
                        body = "«$safeTitle»",
                        route = "/home",
                        actions = actions,
                    )
                }

                KIND_ACCESS_REQUEST_RESOLVED -> {
                    NotificationPresentation(
                        title = "Доступ открыт: «$safeTitle»",
                        body = "Запрос одобрен",
                        route = "/shared",
                        actions = emptyList(),
                    )
                }

                else -> NotificationPresentation(
                    title = safeTitle,
                    body = "Уведомление Q Space",
                    route = "/home",
                    actions = emptyList(),
                )
            }
        }

        private fun JSONObject.optCleanString(key: String): String {
            if (!has(key) || isNull(key)) return ""
            return optString(key, "").trim()
        }
    }
}

data class NotificationActionSpec(
    val label: String,
    val action: String?,
    val isOpen: Boolean = false,
)

data class NotificationPresentation(
    val title: String,
    val body: String,
    val route: String,
    val actions: List<NotificationActionSpec>,
)
