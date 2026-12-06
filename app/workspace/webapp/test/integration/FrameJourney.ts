import opaTest from 'sap/ui/test/opaQunit';
import Opa5 from 'sap/ui/test/Opa5';
import AppPage, { AUGUST_RUN, SEPTEMBER_RUN } from './pages/App';

/**
 * F-06 frame journey (TEST-05, AC-36): opens Close Workspace from the local launchpad, checks the notices,
 * History, the Workspace header and the read-only thread, switches runs, and opens a run from the URL.
 */
Opa5.extendConfig({
  viewNamespace: 'vn.fsoft.sap.ai.closeworkspace.workspace.view.',
  autoWait: true,
  timeout: 60,
});

const onTheApp = new AppPage();

opaTest('shows the notices on every page and lists the seeded runs newest first (F-06 AC-9, AC-14, AC-36)', function () {
  onTheApp.iStartTheAppFromTheLaunchpad();
  onTheApp.iShouldSeeTheNotice('historyPrototypeMessageStrip', 'notice.prototype', 'historyPage');
  onTheApp.iShouldSeeTheNotice('prototypeMessageStrip', 'notice.prototype', 'workspaceContentVBox');
  onTheApp.iShouldSeeTheNotice('sampleDataMessageStrip', 'notice.sampleData', 'workspaceContentVBox');
  onTheApp.iShouldSeeTheNotice('conversationPrototypeMessageStrip', 'notice.prototype', 'conversationPage');
  onTheApp.iShouldSeeTheRunsInHistory([SEPTEMBER_RUN.title, AUGUST_RUN.title], 'status.done');
});

opaTest('shows the September header and its thread with the AI notice on assistant messages only (F-06 AC-15, AC-17, AC-36)', function () {
  onTheApp.iSelectTheRunInHistory(SEPTEMBER_RUN.title);
  onTheApp.iShouldSeeTheWorkspaceHeader(SEPTEMBER_RUN.title, SEPTEMBER_RUN.companyCode, SEPTEMBER_RUN.fiscalPeriod);
  onTheApp.iShouldSeeTheConversation(SEPTEMBER_RUN.messages, [1, 2]);
});

opaTest('switches Workspace and Conversation together to the August run (F-06 AC-16, AC-36)', function () {
  onTheApp.iSelectTheRunInHistory(AUGUST_RUN.title);
  onTheApp.iShouldSeeTheWorkspaceHeader(AUGUST_RUN.title, SEPTEMBER_RUN.companyCode, AUGUST_RUN.fiscalPeriod);
  onTheApp.iShouldSeeTheFirstMessage(AUGUST_RUN.firstMessage);
  onTheApp.iTeardownMyApp();
});

opaTest('selects the run given in the URL (F-06 AC-18, AC-36)', function () {
  onTheApp.iStartTheAppFromTheLaunchpad(`&/runs/${SEPTEMBER_RUN.id}`);
  onTheApp.iShouldSeeTheRunSelectedInHistory(SEPTEMBER_RUN.title);
  onTheApp.iShouldSeeTheWorkspaceHeader(SEPTEMBER_RUN.title, SEPTEMBER_RUN.companyCode, SEPTEMBER_RUN.fiscalPeriod);
  onTheApp.iShouldSeeTheConversation(SEPTEMBER_RUN.messages, [1, 2]);
  onTheApp.iTeardownMyApp();
});
