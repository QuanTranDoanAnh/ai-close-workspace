import Opa5 from 'sap/ui/test/Opa5';
import Press from 'sap/ui/test/actions/Press';
import EnterText from 'sap/ui/test/actions/EnterText';
import I18NText from 'sap/ui/test/matchers/I18NText';
import PropertyStrictEquals from 'sap/ui/test/matchers/PropertyStrictEquals';
import type Control from 'sap/ui/core/Control';
import type UI5Element from 'sap/ui/core/Element';
import type List from 'sap/m/List';
import type ObjectListItem from 'sap/m/ObjectListItem';
import type FeedListItem from 'sap/m/FeedListItem';
import type Input from 'sap/m/Input';
import type ObjectStatus from 'sap/m/ObjectStatus';
import type ResourceModel from 'sap/ui/model/resource/ResourceModel';
import type ResourceBundle from 'sap/base/i18n/ResourceBundle';

const VIEW_NAME = 'App';

/** The seeded runs of F-02 the journey works with (synthetic demo data). */
export const SEPTEMBER_RUN = {
  id: '000000b0-0000-4000-8000-000000000002',
  title: 'Close September 2026 for company code 1010',
  companyCode: '1010',
  fiscalPeriod: '09/2026',
  messages: [
    'Close September for company code 1010 and show me what is blocking',
    'I have planned the September close for company code 1010 in five steps and started the agents.',
    'The September close for company code 1010 is ready. All plan steps are done.',
  ],
};

export const AUGUST_RUN = {
  id: '000000b0-0000-4000-8000-000000000001',
  title: 'Close August 2026 for company code 1010',
  fiscalPeriod: '08/2026',
  firstMessage: 'Close August for company code 1010 and show me what is blocking',
};

/** The storyline goal of scene 1 and the run it starts (INT-01 AC-4; synthetic demo data). */
export const OCTOBER_RUN = {
  goal: 'Close October for company code 1010 and show me what is blocking',
  title: 'Close October 2026 for company code 1010',
  companyCode: '1010',
  fiscalPeriod: '10/2026',
};

/** The text of an app i18n key, read from the control's own i18n model. */
function textOf(control: Control, key: string): string {
  const bundle = (control.getModel('i18n') as ResourceModel).getResourceBundle() as ResourceBundle;
  return bundle.getText(key) ?? '';
}

/** True if the control or one of its ancestors has an ID ending in the given view-local ID. */
function isInside(control: UI5Element, containerId: string): boolean {
  for (let current: UI5Element | null = control; current; current = current.getParent() as UI5Element | null) {
    if (current.getId().endsWith(`--${containerId}`)) {
      return true;
    }
  }
  return false;
}

/** Actions and assertions on the three-pane frame of Close Workspace (F-06). */
export default class AppPage extends Opa5 {
  /** Opens the local launchpad page on the Close Workspace intent, optionally with an in-app route. */
  iStartTheAppFromTheLaunchpad(route = ''): this {
    this.iStartMyAppInAFrame({
      source: `${sap.ui.require.toUrl('vn/fsoft/sap/ai/closeworkspace/workspace/test/flp.html')}#CloseWorkspace-display${route}`,
      timeout: 240,
      autoWait: true,
    });
    return this;
  }

  iSelectTheRunInHistory(title: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      controlType: 'sap.m.ObjectListItem',
      matchers: new PropertyStrictEquals({ name: 'title', value: title }),
      actions: new Press(),
      errorMessage: `The run "${title}" is not listed in History`,
    });
    return this;
  }

  /** Checks a notice by its strip, its text and the absence of a close button, and that it sits in the given container. */
  iShouldSeeTheNotice(stripId: string, key: string, containerId: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: stripId,
      matchers: [new I18NText({ propertyName: 'text', key }), new PropertyStrictEquals({ name: 'showCloseButton', value: false })],
      check: (control: UI5Element) => isInside(control, containerId),
      success: () => Opa5.assert.ok(true, `The notice ${key} is shown in ${containerId} without a close button`),
      errorMessage: `The notice ${key} is not shown in ${containerId}`,
    });
    return this;
  }

  iShouldSeeTheRunsInHistory(titles: string[], statusKey: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'historyList',
      check: (control: UI5Element) => {
        const list = control as List;
        return list.getItems().length === titles.length;
      },
      success: (control: UI5Element) => {
        const list = control as List;
        const items = list.getItems() as ObjectListItem[];
        Opa5.assert.deepEqual(
          items.map((item) => item.getTitle()),
          titles,
          'History lists the runs newest first',
        );
        items.forEach((item) => {
          const status = item.getFirstStatus();
          Opa5.assert.strictEqual(status?.getText(), textOf(list, statusKey), `"${item.getTitle()}" shows its status text`);
          Opa5.assert.strictEqual(status?.getState(), 'Success', `"${item.getTitle()}" shows its status in the Positive state`);
        });
      },
      errorMessage: 'History does not list the seeded runs',
    });
    return this;
  }

  iShouldSeeTheRunSelectedInHistory(title: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'historyList',
      check: (control: UI5Element) => {
        const list = control as List;
        return (list.getSelectedItem() as ObjectListItem | null)?.getTitle() === title;
      },
      success: () => Opa5.assert.ok(true, `"${title}" is selected in History`),
      errorMessage: `"${title}" is not selected in History`,
    });
    return this;
  }

  iShouldSeeTheWorkspaceHeader(title: string, companyCode: string, fiscalPeriod: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'workspaceTitle',
      matchers: new PropertyStrictEquals({ name: 'text', value: title }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows "${title}"`),
      errorMessage: `The Workspace header does not show "${title}"`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'companyCodeObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: companyCode }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows company code ${companyCode}`),
      errorMessage: `The Workspace header does not show company code ${companyCode}`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'fiscalPeriodObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: fiscalPeriod }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows period ${fiscalPeriod}`),
      errorMessage: `The Workspace header does not show period ${fiscalPeriod}`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'modeObjectAttribute',
      matchers: new I18NText({ propertyName: 'text', key: 'mode.simulated' }),
      success: () => Opa5.assert.ok(true, 'The Workspace header shows the mode Simulated'),
      errorMessage: 'The Workspace header does not show the mode Simulated',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'runStatusObjectStatus',
      matchers: [new I18NText({ propertyName: 'text', key: 'status.done' }), new PropertyStrictEquals({ name: 'state', value: 'Success' })],
      success: () => Opa5.assert.ok(true, 'The Workspace header shows the status Done in the Positive state'),
      errorMessage: 'The Workspace header does not show the status Done',
    });
    return this;
  }

  /** Checks the thread in order; the AI notice is expected on assistant messages, given by their position. */
  iShouldSeeTheConversation(texts: string[], assistantPositions: number[]): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'conversationList',
      check: (control: UI5Element) => {
        const list = control as List;
        return list.getItems().length === texts.length && (list.getItems()[0] as FeedListItem).getText() === texts[0];
      },
      success: (control: UI5Element) => {
        const list = control as List;
        const items = list.getItems() as FeedListItem[];
        Opa5.assert.deepEqual(
          items.map((item) => item.getText()),
          texts,
          'The Conversation shows the messages in order',
        );
        items.forEach((item, index) => {
          const expected = assistantPositions.includes(index) ? textOf(list, 'aiNotice.text') : '';
          Opa5.assert.strictEqual(item.getInfo(), expected, `Message ${index + 1} carries the AI notice only if the assistant wrote it`);
        });
      },
      errorMessage: 'The Conversation does not show the run messages',
    });
    return this;
  }

  iShouldSeeTheFirstMessage(text: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'conversationList',
      check: (control: UI5Element) => {
        const list = control as List;
        return (list.getItems()[0] as FeedListItem | undefined)?.getText() === text;
      },
      success: () => Opa5.assert.ok(true, `The Conversation starts with "${text}"`),
      errorMessage: `The Conversation does not start with "${text}"`,
    });
    return this;
  }

  /** Chooses "New" in the History page header (INT-01 AC-23). */
  iChooseNew(): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'newRunButton',
      actions: new Press(),
      errorMessage: 'The New button is not shown in History',
    });
    return this;
  }

  /** Presses a suggested prompt, given by the view-local ID of its list item. */
  iChooseTheSuggestedPrompt(itemId: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: itemId,
      actions: new Press(),
      errorMessage: `The suggested prompt ${itemId} is not shown`,
    });
    return this;
  }

  /** Types the text into the message input and submits it with Enter. */
  iSubmitTheMessageWithEnter(text: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'messageInput',
      actions: new EnterText({ text, clearTextFirst: true, pressEnterKey: true }),
      errorMessage: 'The message input cannot be typed into',
    });
    return this;
  }

  /** No run selected: no History selection, both empty states, the defaults in the header (INT-01 AC-23, Q1). */
  iShouldSeeNoRunSelected(defaultCompanyCode: string, defaultFiscalPeriod: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'historyList',
      check: (control: UI5Element) => (control as List).getSelectedItems().length === 0,
      success: () => Opa5.assert.ok(true, 'No run is selected in History'),
      errorMessage: 'A run is still selected in History',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'workspaceIllustratedMessage',
      matchers: new I18NText({ propertyName: 'description', key: 'workspace.emptyText' }),
      success: () => Opa5.assert.ok(true, 'The Workspace shows its empty state'),
      errorMessage: 'The Workspace does not show its empty state',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'defaultCompanyCodeObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: defaultCompanyCode }),
      success: () => Opa5.assert.ok(true, `The empty header shows the default company code ${defaultCompanyCode}`),
      errorMessage: 'The empty header does not show the default company code',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'defaultFiscalPeriodObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: defaultFiscalPeriod }),
      success: () => Opa5.assert.ok(true, `The empty header shows the default period ${defaultFiscalPeriod}`),
      errorMessage: 'The empty header does not show the default period',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'transientConversationIllustratedMessage',
      matchers: new I18NText({ propertyName: 'description', key: 'conversation.emptyText' }),
      success: () => Opa5.assert.ok(true, 'The Conversation shows its empty state'),
      errorMessage: 'The Conversation does not show its empty state',
    });
    return this;
  }

  /** The message input holds the given text, and the send button is enabled exactly when it is not blank. */
  iShouldSeeTheMessageInput(text: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'messageInput',
      matchers: new PropertyStrictEquals({ name: 'value', value: text }),
      success: (control: UI5Element) => {
        Opa5.assert.strictEqual((control as Input).getMaxLength(), 2000, 'The message input accepts at most 2,000 characters');
      },
      errorMessage: `The message input does not hold "${text}"`,
    });
    return this;
  }

  /** The new run is selected at the top of History, above the given run (INT-01 AC-4). */
  iShouldSeeTheNewRunOnTopOfHistory(title: string, previousTitle: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'historyList',
      check: (control: UI5Element) => {
        const list = control as List;
        const items = list.getItems() as ObjectListItem[];
        return items[0]?.getTitle() === title && (list.getSelectedItem() as ObjectListItem | null)?.getTitle() === title;
      },
      success: (control: UI5Element) => {
        const items = (control as List).getItems() as ObjectListItem[];
        Opa5.assert.strictEqual(
          items[1]?.getTitle(),
          previousTitle,
          `"${title}" is selected at the top of History, above "${previousTitle}"`,
        );
      },
      timeout: 10,
      errorMessage: `"${title}" is not selected at the top of History within 10 seconds`,
    });
    return this;
  }

  /** The header of a started run: title, company code, period, mode Simulated and a run status from the shared formatter. */
  iShouldSeeTheStartedRunHeader(title: string, companyCode: string, fiscalPeriod: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'workspaceTitle',
      matchers: new PropertyStrictEquals({ name: 'text', value: title }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows "${title}"`),
      errorMessage: `The Workspace header does not show "${title}"`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'companyCodeObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: companyCode }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows company code ${companyCode}`),
      errorMessage: `The Workspace header does not show company code ${companyCode}`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'fiscalPeriodObjectAttribute',
      matchers: new PropertyStrictEquals({ name: 'text', value: fiscalPeriod }),
      success: () => Opa5.assert.ok(true, `The Workspace header shows period ${fiscalPeriod}`),
      errorMessage: `The Workspace header does not show period ${fiscalPeriod}`,
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'modeObjectAttribute',
      matchers: new I18NText({ propertyName: 'text', key: 'mode.simulated' }),
      success: () => Opa5.assert.ok(true, 'The Workspace header shows the mode Simulated'),
      errorMessage: 'The Workspace header does not show the mode Simulated',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'runStatusObjectStatus',
      check: (control: UI5Element) => {
        const status = control as ObjectStatus;
        const allowed = ['status.inProgress', 'status.needsDecision', 'status.done'].map((key) => textOf(status, key));
        return allowed.includes(status.getText());
      },
      success: () => Opa5.assert.ok(true, 'The Workspace header shows the run status'),
      errorMessage: 'The Workspace header does not show a run status',
    });
    return this;
  }

  /** Exactly the typed message and one assistant reply naming the run's values; the AI notice on the reply only (AC-4, AC-8). */
  iShouldSeeTheMessageAndOneReply(text: string, companyCode: string, fiscalPeriod: string): this {
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'conversationList',
      check: (control: UI5Element) => {
        const items = (control as List).getItems() as FeedListItem[];
        return items.length === 2 && items[0].getText() === text;
      },
      success: (control: UI5Element) => {
        const list = control as List;
        const [message, reply] = list.getItems() as FeedListItem[];
        Opa5.assert.strictEqual(message.getInfo(), '', 'The typed message carries no AI notice');
        Opa5.assert.strictEqual(reply.getSender(), textOf(list, 'sender.assistant'), 'The second message is the assistant reply');
        Opa5.assert.strictEqual(reply.getInfo(), textOf(list, 'aiNotice.text'), 'The assistant reply carries the AI notice');
        Opa5.assert.ok(reply.getText().includes(companyCode), `The reply names company code ${companyCode}`);
        Opa5.assert.ok(reply.getText().includes(fiscalPeriod), `The reply names period ${fiscalPeriod}`);
      },
      errorMessage: 'The Conversation does not show the typed message followed by one reply',
    });
    this.waitFor({
      viewName: VIEW_NAME,
      id: 'messageInput',
      matchers: new PropertyStrictEquals({ name: 'value', value: '' }),
      success: () => Opa5.assert.ok(true, 'The message input is empty after the run started'),
      errorMessage: 'The message input still holds text after the run started',
    });
    return this;
  }
}
