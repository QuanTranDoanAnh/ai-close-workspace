import BaseController from './BaseController';
import formatter from '../model/formatter';
import ChangePoller from '../model/ChangePoller';
import MessageBox from 'sap/m/MessageBox';
import JSONModel from 'sap/ui/model/json/JSONModel';
import type List from 'sap/m/List';
import type { ListBase$SelectionChangeEvent } from 'sap/m/ListBase';
import type ListItemBase from 'sap/m/ListItemBase';
import type ResponsiveSplitter from 'sap/ui/layout/ResponsiveSplitter';
import type DynamicPageTitle from 'sap/f/DynamicPageTitle';
import type ODataModel from 'sap/ui/model/odata/v4/ODataModel';
import type ODataListBinding from 'sap/ui/model/odata/v4/ODataListBinding';
import type ODataContextBinding from 'sap/ui/model/odata/v4/ODataContextBinding';
import type Context from 'sap/ui/model/odata/v4/Context';
import type Event from 'sap/ui/base/Event';
import type { Route$PatternMatchedEvent } from 'sap/ui/core/routing/Route';

/** Run IDs are UUIDs; anything else in the URL cannot name a run. */
const RUN_ID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HTTP_NOT_FOUND = 404;

interface RunRouteArguments {
  runId: string;
}

interface DataReceivedParameters {
  error?: { status?: number };
}

/**
 * The controller of the three-pane frame: History, Workspace and Conversation (F-06). One element context of the
 * selected run feeds the Workspace and the Conversation, so both panes always show the same run (architecture 5.1).
 * Polling runs through the ChangePoller (AD-06); this controller only provides its ports.
 *
 * @namespace vn.fsoft.sap.ai.closeworkspace.workspace.controller
 */
export default class App extends BaseController {
  public readonly formatter = formatter;

  private poller: ChangePoller;
  private selectedRunId: string | undefined;
  private isStoppedBoxOpen = false;
  private shouldFocusWorkspace = false;

  public override onInit(): void {
    this.setModel(
      new JSONModel({ hasRun: false, settingMode: undefined, historyBusy: false, runBusy: false, messagesBusy: false }),
      'view',
    );
    this.readModeSetting();

    this.poller = new ChangePoller({
      readChangeCounter: (runId) => this.readChangeCounter(runId),
      refreshRun: () => this.getSplitter().getElementBinding()?.refresh(),
      refreshHistory: () => this.getHistoryBinding().requestRefresh(),
      showStopped: () => this.showPollingStopped(),
    });
    this.poller.start();

    const router = this.getRouter();
    router.getRoute('home')?.attachPatternMatched(() => this.showNoRun());
    router.getRoute('run')?.attachPatternMatched((event: Route$PatternMatchedEvent) => {
      this.showRun((event.getParameter('arguments') as RunRouteArguments).runId);
    });
  }

  public override onExit(): void {
    this.poller.destroy();
  }

  public onHistoryListSelectionChange(event: ListBase$SelectionChangeEvent): void {
    const context = event.getParameter('listItem')?.getBindingContext() as Context | undefined;
    const runId = context?.getProperty('ID') as string | undefined;
    if (runId) {
      this.shouldFocusWorkspace = true;
      this.getRouter().navTo('run', { runId });
    }
  }

  public onHistoryDataRequested(): void {
    this.setViewProperty('historyBusy', true);
  }

  public onHistoryDataReceived(): void {
    this.setViewProperty('historyBusy', false);
  }

  /** The items exist only after the update; this keeps the selected run marked after every refresh. */
  public onHistoryListUpdateFinished(): void {
    this.selectRunInHistory();
  }

  public onMessagesDataRequested(): void {
    this.setViewProperty('messagesBusy', true);
  }

  public onMessagesDataReceived(): void {
    this.setViewProperty('messagesBusy', false);
  }

  private showRun(runId: string): void {
    if (!RUN_ID_PATTERN.test(runId)) {
      this.showRunNotFound();
      return;
    }
    if (runId === this.selectedRunId) {
      return;
    }
    this.selectedRunId = runId;
    this.setRunBusy(true);
    this.setViewProperty('hasRun', true);
    this.getSplitter().bindElement({
      path: `/Runs(${runId})`,
      events: {
        dataRequested: () => this.setRunBusy(true),
        dataReceived: (event: Event<DataReceivedParameters>) => this.onRunDataReceived(event),
      },
    });
    this.selectRunInHistory();
    this.poller.selectRun(runId);
  }

  private onRunDataReceived(event: Event<DataReceivedParameters>): void {
    this.setRunBusy(false);
    const error = event.getParameter('error');
    if (error) {
      if (error.status === HTTP_NOT_FOUND) {
        this.showRunNotFound();
      }
      return;
    }
    if (this.shouldFocusWorkspace) {
      this.shouldFocusWorkspace = false;
      (this.byId('workspaceDynamicPageTitle') as DynamicPageTitle).focus();
    }
  }

  private showNoRun(): void {
    this.selectedRunId = undefined;
    this.shouldFocusWorkspace = false;
    this.setViewProperty('hasRun', false);
    this.setRunBusy(false);
    this.getSplitter().unbindElement();
    this.getHistoryList().removeSelections(true);
    this.poller.selectRun(undefined);
  }

  /** FD-09: says what happened and what to do, then returns to the state without a run. */
  private showRunNotFound(): void {
    this.showNoRun();
    MessageBox.error(this.getText('run.notFound'), {
      onClose: () => this.getRouter().navTo('home', {}, true),
    });
  }

  private selectRunInHistory(): void {
    const list = this.getHistoryList();
    const item = list.getItems().find((candidate: ListItemBase) => candidate.getBindingContext()?.getProperty('ID') === this.selectedRunId);
    if (item) {
      list.setSelectedItem(item);
    } else {
      list.removeSelections(true);
    }
  }

  /** Reads the change counter in its own request, never through the pane context (AD-06). */
  private async readChangeCounter(runId: string): Promise<number> {
    const binding = (this.getModel() as ODataModel).bindContext(`/Runs(${runId})`, undefined, {
      $select: 'changeCounter',
      $$groupId: '$direct',
    }) as ODataContextBinding;
    try {
      return (await binding.getBoundContext()?.requestObject('changeCounter')) as number;
    } finally {
      binding.destroy();
    }
  }

  /** One message box at a time (decision 7); Retry resumes, Close leaves polling stopped (decision 9, fix round 1 decision 8). */
  private showPollingStopped(): void {
    if (this.isStoppedBoxOpen) {
      return;
    }
    this.isStoppedBoxOpen = true;
    MessageBox.error(this.getText('polling.stopped'), {
      actions: [MessageBox.Action.RETRY, MessageBox.Action.CLOSE],
      emphasizedAction: MessageBox.Action.RETRY,
      onClose: (action: unknown) => {
        this.isStoppedBoxOpen = false;
        if (action === MessageBox.Action.RETRY) {
          this.poller.retry();
        }
      },
    });
  }

  private readModeSetting(): void {
    const binding = (this.getModel() as ODataModel).bindContext("/Settings('MODE')") as ODataContextBinding;
    const context = binding.getBoundContext();
    if (!context) {
      return;
    }
    context
      .requestObject('value')
      .then(
        (value: unknown) => this.setViewProperty('settingMode', value as string),
        () => this.setViewProperty('settingMode', undefined),
      )
      .finally(() => binding.destroy());
  }

  /**
   * The messages arrive in the run's own request (autoExpandSelect), so the message list fires no request events of
   * its own; the Workspace and the Conversation are busy together until the run context has its data (FD-10, FE-15).
   */
  private setRunBusy(isBusy: boolean): void {
    this.setViewProperty('runBusy', isBusy);
    this.setViewProperty('messagesBusy', isBusy);
  }

  private setViewProperty(name: string, value: unknown): void {
    (this.getModel('view') as JSONModel).setProperty(`/${name}`, value);
  }

  private getSplitter(): ResponsiveSplitter {
    return this.byId('frameResponsiveSplitter') as ResponsiveSplitter;
  }

  private getHistoryList(): List {
    return this.byId('historyList') as List;
  }

  private getHistoryBinding(): ODataListBinding {
    return this.getHistoryList().getBinding('items') as ODataListBinding;
  }
}
