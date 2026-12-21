package pro.qzarov.qcanva.shell

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.Window
import android.view.WindowManager
import android.webkit.MimeTypeMap
import androidx.core.content.IntentCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Native Android shell integration for Q Space:
 * - Hardware touch haptics via DecorView.performHapticFeedback (no VIBRATE permission).
 * - Edge-to-edge transparent system bars with dynamic light/dark icon contrast.
 * - Incoming Share receiver (ACTION_SEND / ACTION_SEND_MULTIPLE) staged safely into
 *   cacheDir/shared_incoming for the WebView to upload and clean up.
 */
@CapacitorPlugin(name = "QSpaceShell")
class QSpaceShellPlugin : Plugin() {

    data class StagedSharedFile(
        val id: String,
        val name: String,
        val mimeType: String,
        val size: Long,
        val path: String,
    ) {
        fun toJSObject(): JSObject = JSObject()
            .put("id", id)
            .put("name", name)
            .put("mimeType", mimeType)
            .put("size", size)
            .put("path", path)
    }

    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "QSpaceShell-IO").apply { isDaemon = true }
    }

    private val stagedLock = Any()
    private val stagedFiles = LinkedHashMap<String, StagedSharedFile>()
    private var pendingSkippedCount = 0

    @Volatile
    private var lastHandledIntentIdentity: Int = 0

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

    override fun load() {
        super.load()
        val appContext = context?.applicationContext
        if (appContext != null) {
            submitIo {
                pruneStaleCacheFiles(appContext)
            }
        }
        // Handle cold-start ACTION_SEND / ACTION_SEND_MULTIPLE launch intents.
        // Duplicate delivery from BridgeActivity.onNewIntent is ignored via intent identity.
        processShareIntent(activity?.intent)
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        ioExecutor.shutdown()
    }

    @PluginMethod
    fun haptic(call: PluginCall) {
        val constant = resolveHapticConstant(call.getString("kind"), Build.VERSION.SDK_INT)
        if (constant == null) {
            call.resolve(JSObject().put("triggered", false))
            return
        }
        val act = activity
        if (act == null || act.isFinishing || act.isDestroyed) {
            call.resolve(JSObject().put("triggered", false))
            return
        }
        act.runOnUiThread {
            val triggered = try {
                act.window?.decorView?.performHapticFeedback(constant) == true
            } catch (e: Exception) {
                Log.w(TAG, "haptic failed", e)
                false
            }
            call.resolve(JSObject().put("triggered", triggered))
        }
    }

    @PluginMethod
    fun setSystemBars(call: PluginCall) {
        val lightBars = call.getBoolean("lightBars") ?: false
        val backgroundColor = call.getString("backgroundColor")
        val act = activity
        if (act == null || act.isFinishing || act.isDestroyed) {
            call.resolve()
            return
        }
        act.runOnUiThread {
            try {
                act.window?.let { applySystemBars(it, lightBars, backgroundColor) }
            } catch (e: Exception) {
                Log.w(TAG, "setSystemBars failed", e)
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun getPendingSharedFiles(call: PluginCall) {
        // Queue on ioExecutor so cold-start stageIncomingUris finishes first (FIFO).
        submitIo(
            onRejected = {
                call.resolve(buildSharedPayload(emptyList(), 0))
            },
        ) {
            val payload = synchronized(stagedLock) {
                val payload = buildSharedPayload(stagedFiles.values.toList(), pendingSkippedCount)
                pendingSkippedCount = 0
                payload
            }
            call.resolve(payload)
        }
    }

    @PluginMethod
    fun clearSharedFiles(call: PluginCall) {
        val idsArray = call.getArray("ids")
        val requestedIds: Set<String>? = if (idsArray != null && idsArray.length() > 0) {
            val set = LinkedHashSet<String>()
            for (i in 0 until idsArray.length()) {
                val id = idsArray.optString(i, "").trim()
                if (id.isNotEmpty()) set.add(id)
            }
            set.ifEmpty { null }
        } else {
            null
        }

        val appContext = context?.applicationContext
        submitIo(
            onRejected = {
                call.resolve(JSObject().put("cleared", 0))
            },
        ) {
            val toDelete = mutableListOf<File>()
            synchronized(stagedLock) {
                if (requestedIds == null) {
                    for (item in stagedFiles.values) {
                        toDelete.add(File(item.path))
                    }
                    stagedFiles.clear()
                    pendingSkippedCount = 0
                } else {
                    for (id in requestedIds) {
                        stagedFiles.remove(id)?.let { item ->
                            toDelete.add(File(item.path))
                        }
                    }
                }
            }

            var cleared = 0
            for (file in toDelete) {
                if (file.exists() && file.delete()) {
                    cleared += 1
                }
            }

            if (requestedIds == null && appContext != null) {
                val dir = File(appContext.cacheDir, SHARED_CACHE_SUBDIR)
                dir.listFiles()?.forEach { orphan ->
                    if (orphan.isFile && orphan.delete()) {
                        cleared += 1
                    }
                }
            }

            call.resolve(JSObject().put("cleared", cleared))
        }
    }

    override fun handleOnNewIntent(intent: Intent?) {
        super.handleOnNewIntent(intent)
        processShareIntent(intent)
    }

    internal fun processShareIntent(intent: Intent?) {
        if (intent == null) return
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return

        val action = intent.action
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

        val identity = System.identityHashCode(intent)
        if (identity == lastHandledIntentIdentity) return
        lastHandledIntentIdentity = identity

        val uris = extractSharedUris(intent)
        if (uris.isEmpty()) return

        val appContext = context?.applicationContext ?: return
        val fallbackMime = intent.type

        submitIo {
            stageIncomingUris(appContext, uris, fallbackMime)
        }
    }

    private fun extractSharedUris(intent: Intent): List<Uri> {
        val seen = LinkedHashSet<String>()
        val result = ArrayList<Uri>()

        fun addUri(uri: Uri?) {
            if (uri == null) return
            val key = uri.toString()
            if (key.isNotEmpty() && seen.add(key)) {
                result.add(uri)
            }
        }

        when (intent.action) {
            Intent.ACTION_SEND -> {
                addUri(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val list = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                list?.forEach { addUri(it) }
            }
        }

        val clipData = intent.clipData
        if (clipData != null) {
            for (i in 0 until clipData.itemCount) {
                addUri(clipData.getItemAt(i)?.uri)
            }
        }

        return result
    }

    private fun stageIncomingUris(appContext: Context, uris: List<Uri>, fallbackMime: String?) {
        val sharedDir = File(appContext.cacheDir, SHARED_CACHE_SUBDIR)
        if (!sharedDir.exists() && !sharedDir.mkdirs()) {
            Log.w(TAG, "cannot create shared cache dir")
            return
        }

        val privateRoots = buildPrivateDataRoots(appContext)
        val packageName = appContext.packageName
        val cappedUris = uris.take(MAX_SHARED_FILES)
        var skipped = (uris.size - cappedUris.size).coerceAtLeast(0)
        val stagedBatch = ArrayList<StagedSharedFile>(cappedUris.size)

        for (uri in cappedUris) {
            val staged = copySingleUri(appContext, sharedDir, uri, fallbackMime, packageName, privateRoots)
            if (staged != null) {
                stagedBatch.add(staged)
            } else {
                skipped += 1
            }
        }

        if (stagedBatch.isEmpty() && skipped == 0) return

        val liveListeners = hasListeners(EVENT_SHARED_FILES_RECEIVED)
        synchronized(stagedLock) {
            for (item in stagedBatch) {
                stagedFiles[item.id] = item
            }
            if (!liveListeners) {
                pendingSkippedCount += skipped
            }
        }

        if (liveListeners) {
            try {
                notifyListeners(
                    EVENT_SHARED_FILES_RECEIVED,
                    buildSharedPayload(stagedBatch, skipped),
                    false,
                )
            } catch (e: Exception) {
                Log.w(TAG, "failed to emit $EVENT_SHARED_FILES_RECEIVED", e)
            }
        }
    }

    private fun copySingleUri(
        appContext: Context,
        sharedDir: File,
        uri: Uri,
        fallbackMime: String?,
        packageName: String,
        privateRoots: List<String>,
    ): StagedSharedFile? {
        val scheme = uri.scheme?.lowercase()
        when (scheme) {
            "content" -> {
                if (uri.authority.equals("$packageName.fileprovider", ignoreCase = true)) {
                    Log.w(TAG, "rejected self fileprovider uri")
                    return null
                }
            }
            "file" -> {
                if (isRejectedFileUriPath(uri.path, packageName, privateRoots)) {
                    Log.w(TAG, "rejected private file uri")
                    return null
                }
            }
            else -> {
                Log.w(TAG, "rejected unsupported share uri scheme: $scheme")
                return null
            }
        }

        val resolver = appContext.contentResolver
        var rawDisplayName: String? = null
        var declaredSize = -1L

        if (scheme == "content") {
            try {
                resolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                    null,
                    null,
                    null,
                )?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                            rawDisplayName = cursor.getString(nameIdx)
                        }
                        if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                            declaredSize = cursor.getLong(sizeIdx)
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "cannot query shared metadata", e)
            }
        } else {
            val file = uri.path?.let { File(it) }
            rawDisplayName = file?.name
            if (file != null && file.isFile) {
                declaredSize = file.length()
            }
        }

        if (declaredSize > MAX_SHARED_FILE_BYTES) {
            Log.w(TAG, "shared file exceeds max bytes ($declaredSize)")
            return null
        }

        val resolvedMime = resolveMimeType(resolver, uri, rawDisplayName, fallbackMime)
        val safeDisplayName = sanitizeSharedFileName(rawDisplayName ?: uri.lastPathSegment, resolvedMime)
        val id = UUID.randomUUID().toString()
        val cacheFileName = buildSafeCacheFileName(id, safeDisplayName)
        val destFile = File(sharedDir, cacheFileName)

        var totalBytes = 0L
        try {
            val input = resolver.openInputStream(uri) ?: return null
            input.use { stream ->
                FileOutputStream(destFile).use { output ->
                    val buffer = ByteArray(COPY_BUFFER_BYTES)
                    while (true) {
                        val read = stream.read(buffer)
                        if (read <= 0) break
                        totalBytes += read
                        if (totalBytes > MAX_SHARED_FILE_BYTES) {
                            throw FileTooLargeException()
                        }
                        output.write(buffer, 0, read)
                    }
                    output.flush()
                }
            }
        } catch (_: FileTooLargeException) {
            destFile.delete()
            Log.w(TAG, "shared stream exceeded max bytes")
            return null
        } catch (e: SecurityException) {
            destFile.delete()
            Log.w(TAG, "no read permission for shared uri", e)
            return null
        } catch (e: IOException) {
            destFile.delete()
            Log.w(TAG, "failed copying shared uri", e)
            return null
        } catch (e: Exception) {
            destFile.delete()
            Log.w(TAG, "unexpected error copying shared uri", e)
            return null
        }

        return StagedSharedFile(
            id = id,
            name = safeDisplayName,
            mimeType = resolvedMime,
            size = totalBytes,
            path = destFile.absolutePath,
        )
    }

    private fun resolveMimeType(
        resolver: android.content.ContentResolver,
        uri: Uri,
        rawName: String?,
        fallbackMime: String?,
    ): String {
        val fromResolver = try {
            resolver.getType(uri)
        } catch (_: Exception) {
            null
        }
        if (!fromResolver.isNullOrBlank() && fromResolver != "*/*") {
            return fromResolver
        }
        val ext = rawName?.substringAfterLast('.', "")?.lowercase().orEmpty()
        if (ext.isNotEmpty()) {
            val fromExt = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
            if (!fromExt.isNullOrBlank()) return fromExt
        }
        if (!fallbackMime.isNullOrBlank() && !fallbackMime.endsWith("/*") && fallbackMime != "*/*") {
            return fallbackMime
        }
        return "application/octet-stream"
    }

    private fun buildPrivateDataRoots(appContext: Context): List<String> {
        val roots = LinkedHashSet<String>()
        fun addFile(file: File?) {
            if (file == null) return
            roots.add(file.absolutePath)
            try {
                roots.add(file.canonicalPath)
            } catch (_: IOException) {
                // ignore
            }
        }
        appContext.applicationInfo?.dataDir?.let { addFile(File(it)) }
        addFile(appContext.filesDir)
        addFile(appContext.cacheDir)
        addFile(appContext.noBackupFilesDir)
        return roots.toList()
    }

    private fun pruneStaleCacheFiles(appContext: Context) {
        val dir = File(appContext.cacheDir, SHARED_CACHE_SUBDIR)
        if (!dir.isDirectory) return
        val cutoff = System.currentTimeMillis() - STALE_CACHE_MAX_AGE_MS
        val activePaths = synchronized(stagedLock) {
            stagedFiles.values.mapTo(HashSet()) { it.path }
        }
        dir.listFiles()?.forEach { file ->
            if (file.isFile && file.lastModified() < cutoff && !activePaths.contains(file.absolutePath)) {
                file.delete()
            }
        }
    }

    private fun buildSharedPayload(items: List<StagedSharedFile>, skippedCount: Int): JSObject {
        val array = JSArray()
        for (item in items) {
            array.put(item.toJSObject())
        }
        return JSObject()
            .put("files", array)
            .put("skippedCount", skippedCount)
    }

    private class FileTooLargeException : IOException()

    companion object {
        private const val TAG = "QSpaceShellPlugin"
        const val EVENT_SHARED_FILES_RECEIVED = "sharedFilesReceived"
        const val SHARED_CACHE_SUBDIR = "shared_incoming"
        const val MAX_SHARED_FILES = 20
        const val MAX_SHARED_FILE_BYTES = 250L * 1024L * 1024L
        private const val COPY_BUFFER_BYTES = 64 * 1024
        private const val MAX_DISPLAY_NAME_LENGTH = 180
        private const val STALE_CACHE_MAX_AGE_MS = 24L * 60L * 60L * 1000L

        private val USER_DATA_DIR_REGEX = Regex("^/data/(?:user|user_de)/\\d+/([^/]+)(?:/.*)?$")

        private val MIME_EXTENSIONS = mapOf(
            "image/jpeg" to "jpg",
            "image/png" to "png",
            "image/webp" to "webp",
            "image/gif" to "gif",
            "image/heic" to "heic",
            "image/heif" to "heif",
            "video/mp4" to "mp4",
            "video/quicktime" to "mov",
            "video/webm" to "webm",
            "audio/mpeg" to "mp3",
            "audio/mp4" to "m4a",
            "audio/ogg" to "ogg",
            "application/pdf" to "pdf",
            "text/plain" to "txt",
            "text/markdown" to "md",
            "application/zip" to "zip",
        )

        /** `--ui-page` of the light theme (`src/styles/01-global.css`). */
        const val LIGHT_BARS_BACKGROUND: Int = 0xFFE4EAE5.toInt()

        /** `--ui-page` of the dark theme; also behind the dark fullscreen media viewer. */
        const val DARK_BARS_BACKGROUND: Int = 0xFF1F2128.toInt()

        private val HEX_COLOR_REGEX = Regex("^#([0-9a-fA-F]{6})$")

        @JvmStatic
        fun parseHexBackgroundColor(backgroundColor: String?): Int? {
            if (backgroundColor == null) return null
            val match = HEX_COLOR_REGEX.matchEntire(backgroundColor.trim()) ?: return null
            val rgb = match.groupValues[1].toIntOrNull(16) ?: return null
            return (0xFF000000L or rgb.toLong()).toInt()
        }

        /**
         * Colour of the window behind the system bars. With WebView < 140 Capacitor's
         * SystemBars pads the decor view instead of letting the page draw under the
         * bars, so this colour, not the page, is what the bar icons sit on. The
         * AppCompat light theme leaves it near-white, which hid the light icons of
         * the dark theme and of the media viewer.
         */
        @JvmStatic
        @JvmOverloads
        fun systemBarsBackground(lightBars: Boolean, backgroundColor: String? = null): Int =
            parseHexBackgroundColor(backgroundColor)
                ?: if (lightBars) LIGHT_BARS_BACKGROUND else DARK_BARS_BACKGROUND

        /**
         * Enables edge-to-edge rendering with transparent system bars, disables the
         * API 29+ gesture-bar contrast scrim, and updates status/nav bar icon contrast.
         *
         * lightBars = true  -> dark icons (for Light app theme)
         * lightBars = false -> light icons (for Dark app theme or fullscreen media viewer)
         */
        @JvmStatic
        @JvmOverloads
        @Suppress("DEPRECATION")
        fun applySystemBars(window: Window, lightBars: Boolean, backgroundColor: String? = null) {
            WindowCompat.setDecorFitsSystemWindows(window, false)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                window.statusBarColor = Color.TRANSPARENT
                window.navigationBarColor = Color.TRANSPARENT
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
                window.isStatusBarContrastEnforced = false
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.attributes = window.attributes.apply {
                    layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                window.attributes = window.attributes.apply {
                    layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
            window.decorView.setBackgroundColor(systemBarsBackground(lightBars, backgroundColor))
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = lightBars
                isAppearanceLightNavigationBars = lightBars
            }
        }

        /**
         * Maps semantic Q Space haptic kinds to Android HapticFeedbackConstants
         * respecting API-level availability (minSdk 24 -> targetSdk 36).
         */
        @JvmStatic
        fun resolveHapticConstant(kind: String?, sdkInt: Int): Int? = when (kind) {
            "tick" -> if (sdkInt >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
            } else {
                HapticFeedbackConstants.CLOCK_TICK
            }
            "selection" -> when {
                sdkInt >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> HapticFeedbackConstants.SEGMENT_TICK
                sdkInt >= Build.VERSION_CODES.O_MR1 -> HapticFeedbackConstants.TEXT_HANDLE_MOVE
                else -> HapticFeedbackConstants.CLOCK_TICK
            }
            "longPress" -> HapticFeedbackConstants.LONG_PRESS
            "confirm" -> if (sdkInt >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.CONTEXT_CLICK
            }
            "reject" -> if (sdkInt >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.REJECT
            } else {
                HapticFeedbackConstants.LONG_PRESS
            }
            else -> null
        }

        /**
         * Sanitizes an untrusted shared filename: strips path separators, traversal
         * segments (`..`), and control characters while keeping readable Unicode names.
         */
        @JvmStatic
        fun sanitizeSharedFileName(rawName: String?, mimeType: String? = null): String {
            var cleaned = (rawName ?: "")
                .replace(Regex("[\\u0000-\\u001F\\u007F]"), "")
                .replace('/', '_')
                .replace('\\', '_')
                .trim()

            while (cleaned.contains("..")) {
                cleaned = cleaned.replace("..", "_")
            }

            cleaned = cleaned.trimStart('.', '_', ' ').trimEnd(' ')

            // Reject strings reduced solely to underscores/dots.
            val hasMeaningfulChar = cleaned.any { it != '_' && it != '.' && !it.isWhitespace() }
            if (!hasMeaningfulChar) {
                val ext = mimeType?.lowercase()?.let { MIME_EXTENSIONS[it] }
                return if (ext != null) "shared_file.$ext" else "shared_file"
            }

            if (cleaned.length > MAX_DISPLAY_NAME_LENGTH) {
                val lastDot = cleaned.lastIndexOf('.')
                val ext = if (lastDot > 0 && cleaned.length - lastDot <= 12) {
                    cleaned.substring(lastDot)
                } else {
                    ""
                }
                val baseMax = (MAX_DISPLAY_NAME_LENGTH - ext.length).coerceAtLeast(1)
                cleaned = cleaned.substring(0, baseMax).trimEnd(' ', '.') + ext
            }

            return cleaned
        }

        /**
         * Builds an ASCII-only cache filename safe for Capacitor.convertFileSrc()
         * without #, ?, %, spaces, or percent-encoding pitfalls.
         */
        @JvmStatic
        fun buildSafeCacheFileName(id: String, safeDisplayName: String): String {
            val safeId = id.replace(Regex("[^A-Za-z0-9-]"), "").ifEmpty { "file" }
            val ascii = safeDisplayName
                .replace(Regex("[^A-Za-z0-9._-]"), "_")
                .replace(Regex("_+"), "_")
                .trimStart('.', '_')
                .take(64)
                .ifEmpty { "shared" }
            return "${safeId}_$ascii"
        }

        /**
         * Blocks `file://` URIs pointing inside the app's own private storage
         * (`/data/data/<pkg>`, `/data/user/<n>/<pkg>`, `/data/user_de/<n>/<pkg>`,
         * `/proc/...`, or explicit app data roots) to prevent self-file exfiltration.
         */
        @JvmStatic
        fun isRejectedFileUriPath(
            rawPath: String?,
            packageName: String,
            privateDataRoots: List<String> = emptyList(),
        ): Boolean {
            if (rawPath.isNullOrBlank()) return true

            val candidates = LinkedHashSet<String>()
            candidates.add(normalizeLexicalPath(rawPath))
            try {
                candidates.add(File(rawPath).canonicalPath)
            } catch (_: IOException) {
                return true
            }

            val normalizedRoots = privateDataRoots
                .filter { it.isNotBlank() }
                .map { normalizeLexicalPath(it).trimEnd('/') }

            val legacyPrivateRoot = "/data/data/$packageName"

            for (path in candidates) {
                val clean = path.trimEnd('/')
                if (clean == "/proc" || clean.startsWith("/proc/")) return true
                if (clean == legacyPrivateRoot || clean.startsWith("$legacyPrivateRoot/")) return true

                val match = USER_DATA_DIR_REGEX.matchEntire(clean)
                if (match != null && match.groupValues[1] == packageName) return true

                for (root in normalizedRoots) {
                    if (clean == root || clean.startsWith("$root/")) return true
                }
            }

            return false
        }

        private fun normalizeLexicalPath(path: String): String {
            val parts = ArrayDeque<String>()
            for (segment in path.replace('\\', '/').split('/')) {
                when {
                    segment.isEmpty() || segment == "." -> continue
                    segment == ".." -> if (parts.isNotEmpty()) parts.removeLast()
                    else -> parts.addLast(segment)
                }
            }
            return "/" + parts.joinToString("/")
        }
    }
}
