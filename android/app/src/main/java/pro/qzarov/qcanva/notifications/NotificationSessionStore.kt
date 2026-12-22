package pro.qzarov.qcanva.notifications

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Log
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface TokenCipher {
    fun encrypt(plaintext: String): String
    fun decrypt(payload: String): String?
}

interface KeyValueStore {
    fun getString(key: String): String?
    fun putString(key: String, value: String?)
    fun getBoolean(key: String, defaultValue: Boolean): Boolean
    fun putBoolean(key: String, value: Boolean)
    fun remove(key: String)
    fun clear()
}

private class SharedPreferencesKeyValueStore(
    private val prefs: SharedPreferences,
) : KeyValueStore {
    override fun getString(key: String): String? = prefs.getString(key, null)

    override fun putString(key: String, value: String?) {
        prefs.edit().apply {
            if (value == null) remove(key) else putString(key, value)
        }.apply()
    }

    override fun getBoolean(key: String, defaultValue: Boolean): Boolean =
        prefs.getBoolean(key, defaultValue)

    override fun putBoolean(key: String, value: Boolean) {
        prefs.edit().putBoolean(key, value).apply()
    }

    override fun remove(key: String) {
        prefs.edit().remove(key).apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }
}

/**
 * Encrypts the bearer JWT at rest using an Android Keystore AES-256-GCM key.
 * Encodes IV and ciphertext as lowercase hex so the format works identically
 * across API 24..36 without depending on java.util.Base64 (API 26+).
 */
class AndroidKeystoreTokenCipher(
    private val alias: String = KEY_ALIAS,
) : TokenCipher {

    override fun encrypt(plaintext: String): String {
        return try {
            encryptWithKey(getOrCreateKey(), plaintext)
        } catch (firstError: Exception) {
            // If the key was invalidated after OS/lockscreen reset, recreate once.
            Log.w(TAG, "Keystore encrypt failed, recreating key", firstError)
            deleteKey()
            encryptWithKey(getOrCreateKey(), plaintext)
        }
    }

    override fun decrypt(payload: String): String? {
        val parts = payload.split(':')
        if (parts.size != 3 || parts[0] != FORMAT_VERSION) return null
        val iv = hexToBytes(parts[1]) ?: return null
        val ciphertext = hexToBytes(parts[2]) ?: return null
        if (iv.size != GCM_IV_BYTES || ciphertext.size <= GCM_TAG_BYTES) return null

        return try {
            val key = getExistingKey() ?: return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (e: Exception) {
            Log.w(TAG, "Keystore decrypt failed", e)
            null
        }
    }

    private fun encryptWithKey(key: SecretKey, plaintext: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        require(iv != null && iv.size == GCM_IV_BYTES) { "Unexpected GCM IV length" }
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        return "$FORMAT_VERSION:${bytesToHex(iv)}:${bytesToHex(ciphertext)}"
    }

    private fun getExistingKey(): SecretKey? {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val entry = keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry
        return entry?.secretKey
    }

    private fun getOrCreateKey(): SecretKey {
        getExistingKey()?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun deleteKey() {
        try {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (keyStore.containsAlias(alias)) {
                keyStore.deleteEntry(alias)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to delete invalidated keystore key", e)
        }
    }

    companion object {
        private const val TAG = "QSpaceNotifCipher"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "qspace_notif_jwt_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val FORMAT_VERSION = "v1"
        private const val GCM_IV_BYTES = 12
        private const val GCM_TAG_BITS = 128
        private const val GCM_TAG_BYTES = 16
        private val HEX_CHARS = "0123456789abcdef".toCharArray()

        internal fun bytesToHex(bytes: ByteArray): String {
            val out = CharArray(bytes.size * 2)
            for (i in bytes.indices) {
                val v = bytes[i].toInt() and 0xFF
                out[i * 2] = HEX_CHARS[v ushr 4]
                out[i * 2 + 1] = HEX_CHARS[v and 0x0F]
            }
            return String(out)
        }

        internal fun hexToBytes(hex: String): ByteArray? {
            if (hex.isEmpty() || hex.length % 2 != 0) return null
            val out = ByteArray(hex.length / 2)
            for (i in out.indices) {
                val hi = Character.digit(hex[i * 2], 16)
                val lo = Character.digit(hex[i * 2 + 1], 16)
                if (hi < 0 || lo < 0) return null
                out[i] = ((hi shl 4) or lo).toByte()
            }
            return out
        }
    }
}

data class ActiveNotificationSession(
    val hubBaseUrl: String,
    val authToken: String,
)

data class PendingLaunchTarget(
    val notificationId: String?,
    val route: String?,
)

/**
 * Thread-safe persistent store for native push session state:
 * - validated hubBaseUrl (HTTPS or loopback/emulator HTTP only)
 * - AES-256-GCM encrypted auth JWT
 * - bounded 64-ID deduplication ring shared between FCM and WorkManager polling
 * - pending deep link target from cold-start notification tap
 */
class NotificationSessionStore(
    private val kv: KeyValueStore,
    private val cipher: TokenCipher,
) {
    private val lock = Any()

    fun saveSession(hubUrl: String, authToken: String, enabled: Boolean): Boolean {
        synchronized(lock) {
            if (!enabled || authToken.isBlank()) {
                clearAuthSessionLocked()
                return false
            }
            val normalizedUrl = normalizeHubBaseUrl(hubUrl)
            if (normalizedUrl == null) {
                clearAuthSessionLocked()
                return false
            }
            val encrypted = try {
                cipher.encrypt(authToken.trim())
            } catch (e: Exception) {
                Log.w(TAG, "Failed to encrypt notification auth token", e)
                clearAuthSessionLocked()
                return false
            }
            kv.putString(KEY_HUB_BASE_URL, normalizedUrl)
            kv.putString(KEY_ENC_AUTH_TOKEN, encrypted)
            kv.putBoolean(KEY_ENABLED, true)
            return true
        }
    }

    fun readActiveSession(): ActiveNotificationSession? {
        synchronized(lock) {
            if (!kv.getBoolean(KEY_ENABLED, false)) return null
            val normalizedUrl = normalizeHubBaseUrl(kv.getString(KEY_HUB_BASE_URL)) ?: return null
            val encrypted = kv.getString(KEY_ENC_AUTH_TOKEN) ?: return null
            val token = cipher.decrypt(encrypted)?.trim()
            if (token.isNullOrEmpty()) return null
            return ActiveNotificationSession(hubBaseUrl = normalizedUrl, authToken = token)
        }
    }

    fun clearAuthToken() {
        synchronized(lock) {
            clearAuthSessionLocked()
        }
    }

    fun clearAll() {
        synchronized(lock) {
            kv.clear()
        }
    }

    fun saveFcmToken(token: String) {
        val clean = token.trim()
        if (clean.isEmpty()) return
        synchronized(lock) {
            kv.putString(KEY_FCM_TOKEN, clean)
        }
    }

    fun getFcmToken(): String? {
        synchronized(lock) {
            return kv.getString(KEY_FCM_TOKEN)?.takeIf { it.isNotBlank() }
        }
    }

    /**
     * Records [notificationId] into the bounded 64-ID deduplication ring.
     * Returns `true` if the ID was newly recorded, or `false` if it was already seen or invalid.
     */
    fun markNotificationPosted(notificationId: String): Boolean {
        if (!NotificationPayload.isValidNotificationId(notificationId)) return false
        synchronized(lock) {
            val ids = readPostedIdsLocked()
            if (ids.contains(notificationId)) return false
            ids.add(notificationId)
            while (ids.size > MAX_POSTED_IDS) {
                val oldest = ids.iterator().next()
                ids.remove(oldest)
            }
            kv.putString(KEY_POSTED_IDS, ids.joinToString(","))
            return true
        }
    }

    fun hasPostedNotificationId(notificationId: String): Boolean {
        synchronized(lock) {
            return readPostedIdsLocked().contains(notificationId)
        }
    }

    fun getPostedNotificationIds(): List<String> {
        synchronized(lock) {
            return readPostedIdsLocked().toList()
        }
    }

    fun savePendingDeepLink(notificationId: String?, route: String?) {
        val cleanId = notificationId?.takeIf { NotificationPayload.isValidNotificationId(it) }
        val cleanRoute = route?.let { NotificationPayload.sanitizeRoute(it) }
        if (cleanId == null && cleanRoute == null) return
        synchronized(lock) {
            kv.putString(KEY_PENDING_NOTIF_ID, cleanId)
            kv.putString(KEY_PENDING_NOTIF_ROUTE, cleanRoute)
        }
    }

    fun consumePendingDeepLink(): PendingLaunchTarget? {
        synchronized(lock) {
            val id = kv.getString(KEY_PENDING_NOTIF_ID)?.takeIf { it.isNotBlank() }
            val route = kv.getString(KEY_PENDING_NOTIF_ROUTE)?.takeIf { it.isNotBlank() }
            kv.remove(KEY_PENDING_NOTIF_ID)
            kv.remove(KEY_PENDING_NOTIF_ROUTE)
            if (id == null && route == null) return null
            return PendingLaunchTarget(notificationId = id, route = route)
        }
    }

    private fun clearAuthSessionLocked() {
        kv.remove(KEY_ENC_AUTH_TOKEN)
        kv.putBoolean(KEY_ENABLED, false)
    }

    private fun readPostedIdsLocked(): LinkedHashSet<String> {
        val raw = kv.getString(KEY_POSTED_IDS).orEmpty()
        val result = LinkedHashSet<String>()
        if (raw.isBlank()) return result
        for (part in raw.split(',')) {
            val trimmed = part.trim()
            if (trimmed.isNotEmpty()) {
                result.add(trimmed)
            }
        }
        return result
    }

    companion object {
        private const val TAG = "QSpaceNotifStore"
        private const val PREFS_NAME = "qspace_notifications_session"
        private const val KEY_HUB_BASE_URL = "hub_base_url"
        private const val KEY_ENC_AUTH_TOKEN = "enc_auth_token"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_FCM_TOKEN = "fcm_token"
        private const val KEY_POSTED_IDS = "posted_notification_ids"
        private const val KEY_PENDING_NOTIF_ID = "pending_notif_id"
        private const val KEY_PENDING_NOTIF_ROUTE = "pending_notif_route"
        const val MAX_POSTED_IDS = 64

        private val LOOPBACK_HTTP_HOSTS = setOf(
            "localhost",
            "127.0.0.1",
            "10.0.2.2",
            "::1",
            "[::1]",
        )

        @Volatile
        private var instance: NotificationSessionStore? = null

        fun forContext(context: Context): NotificationSessionStore {
            instance?.let { return it }
            return synchronized(this) {
                instance ?: NotificationSessionStore(
                    kv = SharedPreferencesKeyValueStore(
                        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE),
                    ),
                    cipher = AndroidKeystoreTokenCipher(),
                ).also { instance = it }
            }
        }

        /**
         * Validates and normalizes the hub base URL:
         * - allows `https://` for any valid host
         * - allows cleartext `http://` ONLY for loopback/emulator hosts (`localhost`, `127.0.0.1`, `10.0.2.2`, `::1`)
         * - rejects arbitrary cleartext `http://`, embedded credentials, query/fragment, and non-HTTP schemes
         * - strips trailing `/api` and trailing `/`
         */
        fun normalizeHubBaseUrl(rawUrl: String?): String? {
            val trimmed = rawUrl?.trim() ?: return null
            if (trimmed.isEmpty()) return null
            val uri = try {
                URI(trimmed)
            } catch (_: Exception) {
                return null
            }
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "https" && scheme != "http") return null
            if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null

            val host = uri.host?.lowercase()?.takeIf { it.isNotBlank() } ?: return null
            if (scheme == "http" && host !in LOOPBACK_HTTP_HOSTS) return null

            val port = uri.port
            if (port != -1 && port !in 1..65535) return null
            val formattedHost = if (host.contains(':') && !host.startsWith('[')) "[$host]" else host
            val authority = if (port != -1) "$formattedHost:$port" else formattedHost

            var path = (uri.rawPath ?: "").trimEnd('/')
            if (path == "/api") {
                path = ""
            } else if (path.endsWith("/api")) {
                path = path.removeSuffix("/api").trimEnd('/')
            }
            return "$scheme://$authority$path"
        }
    }
}
