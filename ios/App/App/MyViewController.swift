import UIKit
import Capacitor
import CapApp_SPM

// Capacitor SPM doesn't auto-discover plugins from the Obj-C runtime
// (the legacy CAP_PLUGIN macro path). Subclass the bridge VC and
// register the in-app GameCenter plugin instance here so the JS layer
// can resolve `registerPlugin('GameCenter')`.
class MyViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(GameCenterPlugin())
    }

    // The move slider sits at the bottom of the screen, where iOS watches
    // for the home / app-switch swipe. Without this the system holds a
    // touch that starts there until it knows it is not its own gesture,
    // and a drag on the slider lands late. Deferring makes the system
    // ask for a second swipe instead.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge {
        return .bottom
    }
}
