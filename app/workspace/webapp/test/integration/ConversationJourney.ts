import opaTest from 'sap/ui/test/opaQunit';
// The frame journey checks the seeded History; importing it first registers its tests before this journey adds a run.
import './FrameJourney';
import AppPage, { OCTOBER_RUN, SEPTEMBER_RUN } from './pages/App';

/**
 * INT-01 conversation journey (TEST-05, AC-37): chooses "New", fills the input from a suggested prompt, types the
 * storyline goal, submits it with Enter and checks the started run in History, the Workspace header and the thread.
 * Scripted mode on the F-02 seed; no live system.
 */
const onTheApp = new AppPage();

opaTest('New clears the selection, shows the empty states and the defaults (INT-01 AC-23, Q1)', function () {
  onTheApp.iStartTheAppFromTheLaunchpad(`&/runs/${SEPTEMBER_RUN.id}`);
  onTheApp.iShouldSeeTheRunSelectedInHistory(SEPTEMBER_RUN.title);
  onTheApp.iChooseNew();
  onTheApp.iShouldSeeNoRunSelected(OCTOBER_RUN.companyCode, OCTOBER_RUN.fiscalPeriod);
});

opaTest('a suggested prompt fills the input and sends nothing (INT-01 AC-26)', function () {
  onTheApp.iChooseTheSuggestedPrompt('storylinePromptStandardListItem');
  onTheApp.iShouldSeeTheMessageInput(OCTOBER_RUN.goal);
  onTheApp.iShouldSeeNoRunSelected(OCTOBER_RUN.companyCode, OCTOBER_RUN.fiscalPeriod);
});

opaTest('the storyline goal starts a run and opens it with the message and one reply (INT-01 AC-4, AC-8, AC-37)', function () {
  onTheApp.iSubmitTheMessageWithEnter(OCTOBER_RUN.goal);
  onTheApp.iShouldSeeTheNewRunOnTopOfHistory(OCTOBER_RUN.title, SEPTEMBER_RUN.title);
  onTheApp.iShouldSeeTheStartedRunHeader(OCTOBER_RUN.title, OCTOBER_RUN.companyCode, OCTOBER_RUN.fiscalPeriod);
  onTheApp.iShouldSeeTheMessageAndOneReply(OCTOBER_RUN.goal, OCTOBER_RUN.companyCode, OCTOBER_RUN.fiscalPeriod);
  onTheApp.iTeardownMyApp();
});
