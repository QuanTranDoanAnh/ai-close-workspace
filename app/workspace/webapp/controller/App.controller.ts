import BaseController from './BaseController';
import formatter from '../model/formatter';
import ChangePoller from '../model/ChangePoller';
import MessageBox from 'sap/m/MessageBox';
import JSONModel from 'sap/ui/model/json/JSONModel';
import InvisibleMessage from 'sap/ui/core/InvisibleMessage';
import { InvisibleMessageMode } from 'sap/ui/core/library';
import type Input from 'sap/m/Input';
import type List from 'sap/m/List';
import type { ListBase$ItemPressEvent, ListBase$SelectionChangeEvent } from 'sap/m/ListBase';
import type ListItemBase from 'sap/m/ListItemBase';
import type StandardListItem from 'sap/m/StandardListItem';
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

/** The Messages record sendMessage returns: stored with run_ID for a started run, transient without (INT-01 D6, Q6). */
interface SentReply {
  run_ID?: string | null;
  role: string;
  text: string;
}

/** A message of the transient feed: shown until the next selection, never stored (INT-01 Q6, D6). */
interface TransientMessage {
  role: string;
  text: string;
  createdAt: Date;
}

/** Where focus goes once an opened run has its data (FE-19): the Workspace after a History selection, the input after a send. */
type FocusTarget = 'workspace' | 'input';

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
  private focusAfterRunLoad: FocusTarget | undefined;

  public override onInit(): void {
    this.setModel(
      new JSONModel({
        hasRun: false,
        settingMode: undefined,
        defaultCompanyCode: undefined,
        defaultFiscalPeriod: undefined,
        historyBusy: false,
        runBusy: false,
        messagesBusy: false,
        draft: '',
        isSending: false,
        sendError: '',
        transientMessages: [],
      }),
      'view',
    );
    this.readSetting('MODE', 'settingMode');
    this.readSetting('DEFAULT_COMPANY_CODE', 'defaultCompanyCode');
    this.readSetting('DEFAULT_FISCAL_PERIOD', 'defaultFiscalPeriod');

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
      this.focusAfterRunLoad = 'workspace';
      this.getRouter().navTo('run', { runId });
    }
  }

  /** "New" clears the selection so that the next message can start a run, and moves focus to the input (INT-01 AC-23). */
  public onNewRunPress(): void {
    this.getRouter().navTo('home');
    this.showNoRun();
    this.getMessageInput().focus();
  }

  /** A suggested prompt only fills the input with its full text; the controller sends it (INT-01 Q8 d, intent 9.3). */
  public onSuggestedPromptsListItemPress(event: ListBase$ItemPressEvent): void {
    const item = event.getParameter('listItem') as StandardListItem | undefined;
    if (item) {
      this.setViewProperty('draft', item.getTitle());
      this.getMessageInput().focus();
    }
  }

  public onMessageInputSubmit(): void {
    void this.sendDraft();
  }

  public onSendPress(): void {
    void this.sendDraft();
  }

  public onSendErrorMessageStripClose(): void {
    this.setViewProperty('sendError', '');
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
    this.clearTransientConversation();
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
    const target = this.focusAfterRunLoad;
    this.focusAfterRunLoad = undefined;
    if (target === 'workspace') {
      (this.byId('workspaceDynamicPageTitle') as DynamicPageTitle).focus();
    } else if (target === 'input') {
      this.getMessageInput().focus();
    }
  }

  private showNoRun(): void {
    this.selectedRunId = undefined;
    this.focusAfterRunLoad = undefined;
    this.clearTransientConversation();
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

  /**
   * Sends the typed text once (INT-01 AC-21): a started run is opened, any other reply is shown in the transient feed;
   * a failure is shown above the input and the text stays (D1). Every reply is announced once (FD-14). Focus returns to
   * the input, ready for the next message; for an opened run once its data is shown, otherwise at once (FE-19).
   */
  private async sendDraft(): Promise<void> {
    const view = this.getModel('view') as JSONModel;
    const text = view.getProperty('/draft') as string;
    if (!this.formatter.canSend.call(this, text, view.getProperty('/isSending') as boolean)) {
      return;
    }
    this.setViewProperty('isSending', true);
    this.setViewProperty('sendError', '');
    const runId = this.selectedRunId;
    const binding = (this.getModel() as ODataModel).bindContext('/sendMessage(...)', undefined, {
      $$groupId: '$direct',
    }) as ODataContextBinding;
    binding.setParameter('runID', runId ?? null);
    binding.setParameter('text', text);
    let isRunOpened = false;
    try {
      // The action has no entity set, so invoke() gives no return value context; the result sits in the bound context.
      await binding.invoke();
      const reply = (await binding.getBoundContext().requestObject()) as SentReply;
      this.setViewProperty('draft', '');
      if (reply.run_ID) {
        isRunOpened = reply.run_ID !== runId;
        this.focusAfterRunLoad = isRunOpened ? 'input' : undefined;
        this.getHistoryBinding().refresh();
        this.getRouter().navTo('run', { runId: reply.run_ID });
      } else {
        this.addTransientMessages(text, reply);
      }
      this.announce(reply.text);
    } catch (error: unknown) {
      const message = (error as Error).message;
      this.setViewProperty('sendError', message);
      this.announce(message);
    } finally {
      binding.destroy();
      this.setViewProperty('isSending', false);
      if (!isRunOpened) {
        this.getMessageInput().focus();
      }
    }
  }

  private addTransientMessages(text: string, reply: SentReply): void {
    const view = this.getModel('view') as JSONModel;
    const messages = (view.getProperty('/transientMessages') as TransientMessage[]).slice();
    const now = new Date();
    messages.push({ role: 'USER', text, createdAt: now }, { role: reply.role, text: reply.text, createdAt: now });
    view.setProperty('/transientMessages', messages);
  }

  private clearTransientConversation(): void {
    this.setViewProperty('transientMessages', []);
    this.setViewProperty('sendError', '');
  }

  private announce(text: string): void {
    InvisibleMessage.getInstance().announce(text, InvisibleMessageMode.Polite);
  }

  /** Reads one setting of the service's Settings projection into a view model property. */
  private readSetting(code: string, property: string): void {
    const binding = (this.getModel() as ODataModel).bindContext(`/Settings('${code}')`) as ODataContextBinding;
    const context = binding.getBoundContext();
    if (!context) {
      return;
    }
    context
      .requestObject('value')
      .then(
        (value: unknown) => this.setViewProperty(property, value as string),
        () => this.setViewProperty(property, undefined),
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

  private getMessageInput(): Input {
    return this.byId('messageInput') as Input;
  }

  private getHistoryList(): List {
    return this.byId('historyList') as List;
  }

  private getHistoryBinding(): ODataListBinding {
    return this.getHistoryList().getBinding('items') as ODataListBinding;
  }
}
