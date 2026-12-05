import UIComponent from 'sap/ui/core/UIComponent';

/**
 * The Close Workspace component: one root view with the three-pane frame, started from the launchpad intent
 * CloseWorkspace-display.
 *
 * @namespace vn.fsoft.sap.ai.closeworkspace.workspace
 */
export default class Component extends UIComponent {
  public static metadata = {
    manifest: 'json',
    interfaces: ['sap.ui.core.IAsyncContentCreation'],
  };

  public override init(): void {
    super.init();
    // The root view is created asynchronously; its controller attaches the route handlers in onInit, so the
    // router starts only then and the run given in the URL is not missed (AC-18).
    void this.rootControlLoaded().then(() => this.getRouter().initialize());
  }
}
