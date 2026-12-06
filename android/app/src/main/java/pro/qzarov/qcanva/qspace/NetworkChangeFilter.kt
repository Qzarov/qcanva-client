package pro.qzarov.qcanva.qspace

/**
 * Pure state machine that filters Android [android.net.ConnectivityManager]
 * callbacks so frequent RSSI / link-bandwidth ticks on Samsung One UI do not
 * spam `iroh::Endpoint::network_change()`.
 *
 * Triggers a change only when the active network handle, transport bitmask
 * (Wi-Fi / cellular / ethernet / VPN), internet-validated state, interface
 * name, or assigned IP addresses actually change.
 */
internal class NetworkChangeFilter {
    data class Fingerprint(
        val networkHandle: Long,
        val transports: Int,
        val validated: Boolean,
        val interfaceName: String?,
        val addresses: List<String>,
    )

    companion object {
        const val TRANSPORT_WIFI = 1 shl 0
        const val TRANSPORT_CELLULAR = 1 shl 1
        const val TRANSPORT_ETHERNET = 1 shl 2
        const val TRANSPORT_VPN = 1 shl 3
    }

    private var last: Fingerprint? = null
    private var activeNetworkHandle: Long = -1L
    private var activeTransports: Int = 0
    private var activeValidated: Boolean = false
    private var activeInterface: String? = null
    private var activeAddresses: List<String> = emptyList()

    @Synchronized
    fun seed(
        networkHandle: Long,
        transports: Int,
        validated: Boolean,
        interfaceName: String?,
        addresses: List<String>,
    ) {
        activeNetworkHandle = networkHandle
        activeTransports = transports
        activeValidated = validated
        activeInterface = interfaceName
        activeAddresses = addresses.sorted()
        last = snapshot()
    }

    @Synchronized
    fun onAvailable(networkHandle: Long): Boolean {
        if (activeNetworkHandle != networkHandle) {
            activeNetworkHandle = networkHandle
            activeInterface = null
            activeAddresses = emptyList()
        }
        return commitIfChanged()
    }

    @Synchronized
    fun onLost(networkHandle: Long): Boolean {
        if (activeNetworkHandle != networkHandle) return false
        activeNetworkHandle = -1L
        activeTransports = 0
        activeValidated = false
        activeInterface = null
        activeAddresses = emptyList()
        return commitIfChanged()
    }

    @Synchronized
    fun onCapabilitiesChanged(networkHandle: Long, transports: Int, validated: Boolean): Boolean {
        activeNetworkHandle = networkHandle
        activeTransports = transports
        activeValidated = validated
        return commitIfChanged()
    }

    @Synchronized
    fun onLinkPropertiesChanged(networkHandle: Long, interfaceName: String?, addresses: List<String>): Boolean {
        activeNetworkHandle = networkHandle
        activeInterface = interfaceName
        activeAddresses = addresses.sorted()
        return commitIfChanged()
    }

    private fun snapshot(): Fingerprint = Fingerprint(
        networkHandle = activeNetworkHandle,
        transports = activeTransports,
        validated = activeValidated,
        interfaceName = activeInterface,
        addresses = activeAddresses,
    )

    private fun commitIfChanged(): Boolean {
        val next = snapshot()
        val prev = last
        last = next
        return prev != null && prev != next
    }
}
