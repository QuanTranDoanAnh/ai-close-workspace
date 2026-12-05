import Controller from 'sap/ui/core/mvc/Controller';
import UIComponent from 'sap/ui/core/UIComponent';
import type Router from 'sap/ui/core/routing/Router';
import type Model from 'sap/ui/model/Model';
import type View from 'sap/ui/core/mvc/View';
import type ResourceModel from 'sap/ui/model/resource/ResourceModel';
import type ResourceBundle from 'sap/base/i18n/ResourceBundle';
import type { TextSource } from '../model/formatter';

/**
 * The base of every controller of the Close Workspace app (UI-08): router, models and translated texts.
 * It implements the TextSource of the shared status formatter, so formatters bound with a leading dot get
 * their texts from the app's i18n model.
 *
 * @namespace vn.fsoft.sap.ai.closeworkspace.workspace.controller
 */
export default abstract class BaseController extends Controller implements TextSource {
  /** The text of an i18n key of the app, with optional placeholder values. */
  public getText(key: string, args?: string[]): string {
    return this.getResourceBundle().getText(key, args) ?? '';
  }

  protected getRouter(): Router {
    return UIComponent.getRouterFor(this);
  }

  /** A model of the view, or of the component while the view does not yet inherit it (onInit). */
  protected getModel(name?: string): Model {
    return ((this.getView() as View).getModel(name) ?? (this.getOwnerComponent() as UIComponent).getModel(name)) as Model;
  }

  protected setModel(model: Model, name?: string): void {
    (this.getView() as View).setModel(model, name);
  }

  private getResourceBundle(): ResourceBundle {
    const component = this.getOwnerComponent() as UIComponent;
    return (component.getModel('i18n') as ResourceModel).getResourceBundle() as ResourceBundle;
  }
}
