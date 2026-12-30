package pro.qzarov.qcanva.notifications

import pro.qzarov.qcanva.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class NotificationsNativeTest {

    private class InMemoryKeyValueStore : KeyValueStore {
        val strings = LinkedHashMap<String, String>()
        val booleans = LinkedHashMap<String, Boolean>()

        override fun getString(key: String): String? = strings[key]

        override fun putString(key: String, value: String?) {
            if (value == null) strings.remove(key) else strings[key] = value
        }

        override fun getBoolean(key: String, defaultValue: Boolean): Boolean =
            booleans[key] ?: defaultValue

        override fun putBoolean(key: String, value: Boolean) {
            booleans[key] = value
        }

        override fun remove(key: String) {
            strings.remove(key)
            booleans.remove(key)
        }

        override fun clear() {
            strings.clear()
            booleans.clear()
        }
    }

    private class JvmAesGcmCipher : TokenCipher {
        private val random = SecureRandom()
        private var key: SecretKey = generateKey()

        private fun generateKey(): SecretKey =
            KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

        fun rotateKey() {
            key = generateKey()
        }

        override fun encrypt(plaintext: String): String {
            val iv = ByteArray(12).also { random.nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
            val ct = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
            return "v1:${AndroidKeystoreTokenCipher.bytesToHex(iv)}:${AndroidKeystoreTokenCipher.bytesToHex(ct)}"
        }

        override fun decrypt(payload: String): String? {
            val parts = payload.split(':')
            if (parts.size != 3 || parts[0] != "v1") return null
            val iv = AndroidKeystoreTokenCipher.hexToBytes(parts[1]) ?: return null
            val ct = AndroidKeystoreTokenCipher.hexToBytes(parts[2]) ?: return null
            return try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
                String(cipher.doFinal(ct), Charsets.UTF_8)
            } catch (_: Exception) {
                null
            }
        }
    }

    @Test
    fun normalizesHubBaseUrlsAndRejectsCleartextHttp() {
        assertEquals(
            "https://qcanva.qzarov.pro",
            NotificationSessionStore.normalizeHubBaseUrl("https://qcanva.qzarov.pro/api/"),
        )
        assertEquals(
            "https://qcanva.qzarov.pro",
            NotificationSessionStore.normalizeHubBaseUrl("  https://QCANVA.QZAROV.PRO/  "),
        )
        assertEquals(
            "https://hub.example.com:8443/sub",
            NotificationSessionStore.normalizeHubBaseUrl("https://hub.example.com:8443/sub/api"),
        )
        assertEquals(
            "http://10.0.2.2:3000",
            NotificationSessionStore.normalizeHubBaseUrl("http://10.0.2.2:3000/api/"),
        )
        assertEquals(
            "http://localhost:3000",
            NotificationSessionStore.normalizeHubBaseUrl("http://localhost:3000/"),
        )
        assertEquals(
            "http://127.0.0.1:4100",
            NotificationSessionStore.normalizeHubBaseUrl("http://127.0.0.1:4100/api"),
        )

        // Reject cleartext remote hosts and malformed/unsafe URLs.
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("http://evil.example.com"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("http://192.168.1.50:3000"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("ftp://qcanva.qzarov.pro"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("javascript:alert(1)"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("https://user:pass@qcanva.qzarov.pro"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl("https://qcanva.qzarov.pro?token=1"))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl(""))
        assertNull(NotificationSessionStore.normalizeHubBaseUrl(null))
    }

    @Test
    fun encryptsAuthTokenAtRestAndHandlesKeyInvalidation() {
        val kv = InMemoryKeyValueStore()
        val cipher = JvmAesGcmCipher()
        val store = NotificationSessionStore(kv, cipher)

        assertTrue(store.saveSession("https://qcanva.qzarov.pro/api", "jwt-secret-value", true))
        val rawStored = kv.getString("enc_auth_token")
        assertNotNull(rawStored)
        assertFalse(rawStored!!.contains("jwt-secret-value"))

        val session = store.readActiveSession()
        assertNotNull(session)
        assertEquals("https://qcanva.qzarov.pro", session!!.hubBaseUrl)
        assertEquals("jwt-secret-value", session.authToken)

        // Key rotation / invalidation fails closed (returns null instead of throwing).
        cipher.rotateKey()
        assertNull(store.readActiveSession())

        // Saving with an insecure cleartext URL rejects and clears session.
        assertFalse(store.saveSession("http://evil.example.com", "jwt-2", true))
        assertNull(store.readActiveSession())

        // Re-save valid session, then verify clearAuthToken disables it.
        assertTrue(store.saveSession("http://10.0.2.2:3000/api", "jwt-emulator", true))
        assertEquals("jwt-emulator", store.readActiveSession()?.authToken)
        store.clearAuthToken()
        assertNull(store.readActiveSession())
    }

    @Test
    fun enforcesBounded64IdDeduplicationRing() {
        val store = NotificationSessionStore(InMemoryKeyValueStore(), JvmAesGcmCipher())
        val ids = (1..65).map { UUID.randomUUID().toString() }

        assertTrue(store.markNotificationPosted(ids[0]))
        // Duplicate ID is rejected.
        assertFalse(store.markNotificationPosted(ids[0]))
        // Invalid UUID is rejected.
        assertFalse(store.markNotificationPosted("not-a-uuid"))

        for (i in 1 until 64) {
            assertTrue(store.markNotificationPosted(ids[i]))
        }
        assertEquals(64, store.getPostedNotificationIds().size)
        assertTrue(store.hasPostedNotificationId(ids[0]))

        // Inserting the 65th ID evicts the oldest (ids[0]).
        assertTrue(store.markNotificationPosted(ids[64]))
        assertEquals(64, store.getPostedNotificationIds().size)
        assertFalse(store.hasPostedNotificationId(ids[0]))
        assertTrue(store.hasPostedNotificationId(ids[1]))
        assertTrue(store.hasPostedNotificationId(ids[64]))
    }

    @Test
    fun consumesPendingDeepLinkExactlyOnceAndSanitizesRoutes() {
        val store = NotificationSessionStore(InMemoryKeyValueStore(), JvmAesGcmCipher())
        val validId = UUID.randomUUID().toString()

        store.savePendingDeepLink(validId, "/shared")
        val consumed = store.consumePendingDeepLink()
        assertNotNull(consumed)
        assertEquals(validId, consumed!!.notificationId)
        assertEquals("/shared", consumed.route)
        assertNull(store.consumePendingDeepLink())

        // External URL route falls back to /home.
        store.savePendingDeepLink("bad-id", "https://evil.example.com")
        val sanitized = store.consumePendingDeepLink()
        assertNotNull(sanitized)
        assertNull(sanitized!!.notificationId)
        assertEquals("/home", sanitized.route)
    }

    @Test
    fun parsesFcmPayloadsAndFormatsPresentations() {
        val inviteId = UUID.randomUUID().toString()
        val invite = NotificationPayload.fromFcmData(
            mapOf(
                "type" to "share_invite",
                "notificationId" to inviteId,
                "kind" to "share_invite",
                "title" to "Отпуск 2026",
                "actionState" to "pending",
                "targetType" to "folder",
                "targetId" to UUID.randomUUID().toString(),
                "actorName" to "Анна",
                "actorHandle" to "anna",
            ),
        )
        assertNotNull(invite)
        val invitePres = NotificationPayload.formatPresentation(invite!!)
        assertEquals("Анна: «Отпуск 2026»", invitePres.title)
        assertEquals("Приглашение в Q Space", invitePres.body)
        assertEquals("/shared", invitePres.route)
        assertEquals(3, invitePres.actions.size)
        assertEquals("Добавить к себе", invitePres.actions[0].label)
        assertEquals("accept", invitePres.actions[0].action)
        assertEquals("Открыть", invitePres.actions[1].label)
        assertTrue(invitePres.actions[1].isOpen)
        assertEquals("Отклонить", invitePres.actions[2].label)
        assertEquals("decline", invitePres.actions[2].action)

        // Fallback title without actorName/actorHandle
        val anonInvite = invite.copy(actorName = "", actorHandle = "")
        assertEquals("Приглашение: «Отпуск 2026»", NotificationPayload.formatPresentation(anonInvite).title)

        // access_request_created
        val reqId = UUID.randomUUID().toString()
        val req = NotificationPayload.fromFcmData(
            mapOf(
                "notificationId" to reqId,
                "kind" to "access_request_created",
                "title" to "Дизайн-система",
                "actionState" to "pending",
                "actorName" to "",
                "actorHandle" to "dmitry",
            ),
        )
        assertNotNull(req)
        val reqPres = NotificationPayload.formatPresentation(req!!)
        assertEquals("@dmitry: запрос доступа", reqPres.title)
        assertEquals("«Дизайн-система»", reqPres.body)
        assertEquals("/home", reqPres.route)
        assertEquals(listOf("approve_request", null, "decline_request"), reqPres.actions.map { it.action })
        assertEquals(listOf("Разрешить", "Открыть", "Отклонить"), reqPres.actions.map { it.label })

        // access_request_resolved has no action buttons
        val resolvedId = UUID.randomUUID().toString()
        val resolved = NotificationPayload.fromFcmData(
            mapOf(
                "notificationId" to resolvedId,
                "kind" to "access_request_resolved",
                "title" to "Дизайн-система",
                "actionState" to "info",
            ),
        )
        assertNotNull(resolved)
        val resolvedPres = NotificationPayload.formatPresentation(resolved!!)
        assertEquals("Доступ открыт: «Дизайн-система»", resolvedPres.title)
        assertEquals("Запрос одобрен", resolvedPres.body)
        assertEquals("/shared", resolvedPres.route)
        assertTrue(resolvedPres.actions.isEmpty())

        // Rejects invalid UUID & unknown kind
        assertNull(
            NotificationPayload.fromFcmData(
                mapOf("notificationId" to "../etc/passwd", "kind" to "share_invite"),
            ),
        )
        assertNull(
            NotificationPayload.fromFcmData(
                mapOf("notificationId" to UUID.randomUUID().toString(), "kind" to "unknown_kind"),
            ),
        )
    }

    @Test
    fun parsesApiListResponseAndHandlesNullActorFields() {
        val id1 = UUID.randomUUID().toString()
        val id2 = UUID.randomUUID().toString()
        val json = """
            {
              "items": [
                {
                  "id": "$id1",
                  "kind": "share_invite",
                  "title": "Бюджет",
                  "actionState": "pending",
                  "targetType": "resource",
                  "targetId": "${UUID.randomUUID()}",
                  "actor": { "name": null, "handle": "vlad" }
                },
                {
                  "id": "bad-id",
                  "kind": "share_invite",
                  "title": "Should Skip",
                  "actionState": "pending"
                },
                {
                  "id": "$id2",
                  "kind": "access_request_resolved",
                  "title": "Прототип",
                  "actionState": "info",
                  "actor": { "name": "Мария", "handle": null }
                }
              ],
              "unreadCount": 2
            }
        """.trimIndent()

        val items = NotificationPayload.parseApiListResponse(json)
        assertEquals(2, items.size)
        assertEquals(id1, items[0].notificationId)
        assertEquals("", items[0].actorName)
        assertEquals("vlad", items[0].actorHandle)
        assertTrue(NotificationPayload.shouldPostFromSync(items[0]))
        assertEquals("@vlad: «Бюджет»", NotificationPayload.formatPresentation(items[0]).title)

        assertEquals(id2, items[1].notificationId)
        assertEquals("Мария", items[1].actorName)
        assertEquals("", items[1].actorHandle)
        assertFalse(NotificationPayload.shouldPostFromSync(items[1]))
    }

    @Test
    fun validatesActionsAndClassifiesHttpResponses() {
        assertTrue(NotificationPayload.isValidAction("accept"))
        assertTrue(NotificationPayload.isValidAction("decline"))
        assertTrue(NotificationPayload.isValidAction("approve_request"))
        assertTrue(NotificationPayload.isValidAction("decline_request"))
        assertFalse(NotificationPayload.isValidAction("delete_everything"))
        assertFalse(NotificationPayload.isValidAction(""))
        assertFalse(NotificationPayload.isValidAction(null))

        assertEquals(
            NotificationActionReceiver.ActionOutcome.COMPLETED,
            NotificationActionReceiver.classifyActionResponse(200),
        )
        assertEquals(
            NotificationActionReceiver.ActionOutcome.COMPLETED,
            NotificationActionReceiver.classifyActionResponse(201),
        )
        assertEquals(
            NotificationActionReceiver.ActionOutcome.ALREADY_RESOLVED,
            NotificationActionReceiver.classifyActionResponse(404),
        )
        assertEquals(
            NotificationActionReceiver.ActionOutcome.ALREADY_RESOLVED,
            NotificationActionReceiver.classifyActionResponse(409),
        )
        assertEquals(
            NotificationActionReceiver.ActionOutcome.UNAUTHORIZED,
            NotificationActionReceiver.classifyActionResponse(401),
        )
        assertEquals(
            NotificationActionReceiver.ActionOutcome.FAILED,
            NotificationActionReceiver.classifyActionResponse(503),
        )
    }

    @Test
    fun aFolderRuleRefusalIsNotAnAlreadyResolvedRequest() {
        val refused = NotificationActionReceiver.ActionOutcome.REFUSED
        val resolved = NotificationActionReceiver.ActionOutcome.ALREADY_RESOLVED
        fun body(code: String) = """{"statusCode":409,"code":"$code","message":"raw"}"""

        assertEquals(refused, NotificationActionReceiver.classifyActionResponse(409, body("hub_rule_active")))
        assertEquals(refused, NotificationActionReceiver.classifyActionResponse(409, body("folder_shared")))

        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(409, body("already_resolved")))
        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(409, """{"message":"no code"}"""))
        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(409, "<html>Conflict</html>"))
        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(409, ""))
        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(409, null))
        assertEquals(resolved, NotificationActionReceiver.classifyActionResponse(404, body("hub_rule_active")))

        assertEquals(
            R.string.notification_refusal_rule_active,
            NotificationActionReceiver.refusalReason(body("hub_rule_active")),
        )
        assertEquals(
            R.string.notification_refusal_folder_shared,
            NotificationActionReceiver.refusalReason(body("folder_shared")),
        )
        assertEquals(null, NotificationActionReceiver.refusalReason(body("hub_drop_in_progress")))
    }

    @Test
    fun encodesAndDecodesHexSafely() {
        val sample = byteArrayOf(0x00, 0x0f, 0x7f, 0x80.toByte(), 0xff.toByte())
        val hex = AndroidKeystoreTokenCipher.bytesToHex(sample)
        assertEquals("000f7f80ff", hex)
        assertTrue(sample.contentEquals(AndroidKeystoreTokenCipher.hexToBytes(hex)))
        assertNull(AndroidKeystoreTokenCipher.hexToBytes(""))
        assertNull(AndroidKeystoreTokenCipher.hexToBytes("abc"))
        assertNull(AndroidKeystoreTokenCipher.hexToBytes("zzzz"))
    }
}
