package pro.qzarov.qcanva.qspace

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkChangeFilterTest {
    @Test
    fun ignoresRssiAndBandwidthTicksOnSameNetwork() {
        val filter = NetworkChangeFilter()
        filter.seed(
            networkHandle = 100L,
            transports = NetworkChangeFilter.TRANSPORT_WIFI,
            validated = true,
            interfaceName = "wlan0",
            addresses = listOf("192.168.1.42", "fe80::1"),
        )

        // Initial callback burst and repeated RSSI/bandwidth capability ticks must not trigger.
        assertFalse(filter.onAvailable(100L))
        assertFalse(filter.onCapabilitiesChanged(100L, NetworkChangeFilter.TRANSPORT_WIFI, validated = true))
        assertFalse(filter.onLinkPropertiesChanged(100L, "wlan0", listOf("fe80::1", "192.168.1.42")))
        assertFalse(filter.onCapabilitiesChanged(100L, NetworkChangeFilter.TRANSPORT_WIFI, validated = true))
    }

    @Test
    fun triggersOnWifiToCellularHandoverAndIpChange() {
        val filter = NetworkChangeFilter()
        filter.seed(
            networkHandle = 100L,
            transports = NetworkChangeFilter.TRANSPORT_WIFI,
            validated = true,
            interfaceName = "wlan0",
            addresses = listOf("192.168.1.42"),
        )

        // Handover to LTE network handle 200.
        assertTrue(filter.onAvailable(200L))
        assertTrue(filter.onCapabilitiesChanged(200L, NetworkChangeFilter.TRANSPORT_CELLULAR, validated = true))
        assertTrue(filter.onLinkPropertiesChanged(200L, "rmnet0", listOf("10.0.0.5")))

        // Stale onLost for old Wi-Fi handle 100 must be ignored.
        assertFalse(filter.onLost(100L))

        // IP lease renewal on active network triggers.
        assertTrue(filter.onLinkPropertiesChanged(200L, "rmnet0", listOf("10.0.0.9")))

        // Active network lost triggers.
        assertTrue(filter.onLost(200L))
    }

    @Test
    fun triggersWhenValidationTransitionsTrue() {
        val filter = NetworkChangeFilter()
        filter.seed(
            networkHandle = 100L,
            transports = NetworkChangeFilter.TRANSPORT_WIFI,
            validated = false,
            interfaceName = "wlan0",
            addresses = listOf("192.168.1.42"),
        )

        assertTrue(filter.onCapabilitiesChanged(100L, NetworkChangeFilter.TRANSPORT_WIFI, validated = true))
        assertFalse(filter.onCapabilitiesChanged(100L, NetworkChangeFilter.TRANSPORT_WIFI, validated = true))
    }

    @Test
    fun triggersOnFirstNetworkAfterOfflineBootSeed() {
        val filter = NetworkChangeFilter()
        filter.seed(
            networkHandle = -1L,
            transports = 0,
            validated = false,
            interfaceName = null,
            addresses = emptyList(),
        )

        assertTrue(filter.onAvailable(300L))
    }
}
