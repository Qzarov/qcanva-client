package pro.qzarov.qcanva.shell

import android.os.Build
import android.view.HapticFeedbackConstants
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QSpaceShellPluginTest {

    @Test
    fun paintsTheWindowBehindTheBarsInThePageColourOfTheTheme() {
        // Dark icons sit on the light page colour, light icons on the dark one.
        assertEquals(0xFFE4EAE5.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = true))
        assertEquals(0xFF1F2128.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = false))
        assertEquals(0xFF0E1326.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = false, backgroundColor = "#0e1326"))
        assertEquals(0xFFE8E4DD.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = true, backgroundColor = "#e8e4dd"))
        // Invalid hex strings fall back cleanly to the polarity default.
        assertEquals(0xFFE4EAE5.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = true, backgroundColor = "not-a-color"))
        assertEquals(0xFF1F2128.toInt(), QSpaceShellPlugin.systemBarsBackground(lightBars = false, backgroundColor = "#123"))
    }

    @Test
    fun resolvesHapticConstantsAcrossApiLevels() {
        // API 34+ (Android 14 / 15 / 16 - Galaxy S24)
        assertEquals(
            HapticFeedbackConstants.SEGMENT_FREQUENT_TICK,
            QSpaceShellPlugin.resolveHapticConstant("tick", Build.VERSION_CODES.UPSIDE_DOWN_CAKE),
        )
        assertEquals(
            HapticFeedbackConstants.SEGMENT_TICK,
            QSpaceShellPlugin.resolveHapticConstant("selection", Build.VERSION_CODES.UPSIDE_DOWN_CAKE),
        )
        assertEquals(
            HapticFeedbackConstants.LONG_PRESS,
            QSpaceShellPlugin.resolveHapticConstant("longPress", Build.VERSION_CODES.UPSIDE_DOWN_CAKE),
        )
        assertEquals(
            HapticFeedbackConstants.CONFIRM,
            QSpaceShellPlugin.resolveHapticConstant("confirm", Build.VERSION_CODES.UPSIDE_DOWN_CAKE),
        )
        assertEquals(
            HapticFeedbackConstants.REJECT,
            QSpaceShellPlugin.resolveHapticConstant("reject", Build.VERSION_CODES.UPSIDE_DOWN_CAKE),
        )

        // API 30..33 (Android 11-13)
        assertEquals(
            HapticFeedbackConstants.CLOCK_TICK,
            QSpaceShellPlugin.resolveHapticConstant("tick", Build.VERSION_CODES.R),
        )
        assertEquals(
            HapticFeedbackConstants.TEXT_HANDLE_MOVE,
            QSpaceShellPlugin.resolveHapticConstant("selection", Build.VERSION_CODES.R),
        )
        assertEquals(
            HapticFeedbackConstants.CONFIRM,
            QSpaceShellPlugin.resolveHapticConstant("confirm", Build.VERSION_CODES.R),
        )
        assertEquals(
            HapticFeedbackConstants.REJECT,
            QSpaceShellPlugin.resolveHapticConstant("reject", Build.VERSION_CODES.R),
        )

        // API 29 (Android 10)
        assertEquals(
            HapticFeedbackConstants.CONTEXT_CLICK,
            QSpaceShellPlugin.resolveHapticConstant("confirm", Build.VERSION_CODES.Q),
        )
        assertEquals(
            HapticFeedbackConstants.LONG_PRESS,
            QSpaceShellPlugin.resolveHapticConstant("reject", Build.VERSION_CODES.Q),
        )

        // API 24..26 (minSdk fallback for TEXT_HANDLE_MOVE which was added in API 27)
        assertEquals(
            HapticFeedbackConstants.CLOCK_TICK,
            QSpaceShellPlugin.resolveHapticConstant("selection", Build.VERSION_CODES.N),
        )

        // Unknown / null
        assertNull(QSpaceShellPlugin.resolveHapticConstant("unknown", Build.VERSION_CODES.UPSIDE_DOWN_CAKE))
        assertNull(QSpaceShellPlugin.resolveHapticConstant(null, Build.VERSION_CODES.UPSIDE_DOWN_CAKE))
    }

    @Test
    fun sanitizesSharedFileNamesAgainstTraversalAndControlChars() {
        assertEquals(
            "photo.jpg",
            QSpaceShellPlugin.sanitizeSharedFileName("photo.jpg", "image/jpeg"),
        )
        assertEquals(
            "Фото с моря 2026.heic",
            QSpaceShellPlugin.sanitizeSharedFileName("Фото с моря 2026.heic", "image/heic"),
        )
        assertEquals(
            "etc_passwd",
            QSpaceShellPlugin.sanitizeSharedFileName("../../etc/passwd", "text/plain"),
        )
        assertEquals(
            "evil_file.pdf",
            QSpaceShellPlugin.sanitizeSharedFileName("..\\..\\evil\u0000\u0007_file.pdf", "application/pdf"),
        )
        assertEquals(
            "shared_file.png",
            QSpaceShellPlugin.sanitizeSharedFileName("../../../", "image/png"),
        )
        assertEquals(
            "shared_file",
            QSpaceShellPlugin.sanitizeSharedFileName("   ", "application/octet-stream"),
        )

        val hugeName = "a".repeat(250) + ".mp4"
        val sanitizedHuge = QSpaceShellPlugin.sanitizeSharedFileName(hugeName, "video/mp4")
        assertTrue(sanitizedHuge.length <= 180)
        assertTrue(sanitizedHuge.endsWith(".mp4"))
    }

    @Test
    fun buildsUrlSafeAsciiCacheFileName() {
        val cacheName = QSpaceShellPlugin.buildSafeCacheFileName(
            "abc-123",
            "Отчёт #1? %20 тест.pdf",
        )
        assertTrue(cacheName.startsWith("abc-123_"))
        assertTrue(cacheName.matches(Regex("^[A-Za-z0-9._-]+$")))
        assertFalse(cacheName.contains('#'))
        assertFalse(cacheName.contains('?'))
        assertFalse(cacheName.contains('%'))
        assertFalse(cacheName.contains(' '))
    }

    @Test
    fun rejectsPrivateAppDataFileUrisAndAllowsExternalStorage() {
        val pkg = "pro.qzarov.qcanva"
        val roots = listOf("/data/user/0/$pkg", "/data/user/0/$pkg/cache")

        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/data/data/$pkg/shared_prefs/CapacitorStorage.xml", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/data/data/$pkg/databases/app.db", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/data/user/0/$pkg/files/secret.json", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/data/user_de/0/$pkg/files/token", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/data/data/other/../$pkg/shared_prefs/a.xml", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("/proc/self/fd/12", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath("", pkg, roots))
        assertTrue(QSpaceShellPlugin.isRejectedFileUriPath(null, pkg, roots))

        assertFalse(QSpaceShellPlugin.isRejectedFileUriPath("/storage/emulated/0/Download/report.pdf", pkg, roots))
        assertFalse(QSpaceShellPlugin.isRejectedFileUriPath("/storage/emulated/0/DCIM/Camera/IMG_001.jpg", pkg, roots))
        // Different package prefix must not be falsely matched when only prefix matches without slash
        assertFalse(QSpaceShellPlugin.isRejectedFileUriPath("/data/data/pro.qzarov.qcanva.other/cache/a.txt", pkg, roots))
    }
}
