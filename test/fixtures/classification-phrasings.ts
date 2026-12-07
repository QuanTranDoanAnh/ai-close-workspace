/**
 * The classification test set of INT-01 AC-27 (T8, T9): phrasings of a close request with the company code and period
 * each one names, and out-of-scope phrasings. A close phrasing that names no company code or no period leaves that
 * value undefined: the defaults are applied later, by the start decision (Q1), never by the extraction (Q2, R4).
 *
 * Close phrasings that name a company code or period outside the demo scope (1710, 2000, 11/2026, 09/2026) are still
 * close requests: they are classified START_CLOSE_RUN and refused afterwards by the start decision (Q3).
 */

export interface ClosePhrasing {
  text: string;
  companyCode?: string;
  fiscalPeriod?: string;
}

/** The storyline goal of scene 1. */
export const STORYLINE_GOAL = 'Close October for company code 1010 and show me what is blocking';

/** 32 phrasings of a close request. */
export const CLOSE_PHRASINGS: ClosePhrasing[] = [
  { text: STORYLINE_GOAL, companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Close October for company code 1010', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Start the month-end close' },
  { text: 'Close October and show me what is blocking', fiscalPeriod: '10/2026' },
  { text: 'Close company code 1010 and show me what is blocking', companyCode: '1010' },
  { text: 'Close the books for October', fiscalPeriod: '10/2026' },
  { text: 'Run the month-end close for company code 1010', companyCode: '1010' },
  { text: 'Please close October 2026 for company code 1010', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Start the close for period 10/2026', fiscalPeriod: '10/2026' },
  { text: 'Close period 2026-10 for company code 1010', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Can you close October for me?', fiscalPeriod: '10/2026' },
  { text: 'Begin the October close for company code 1010', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'I want to close the month of October', fiscalPeriod: '10/2026' },
  { text: 'Kick off the month-end close for October', fiscalPeriod: '10/2026' },
  { text: 'Close the period for company code 1010 and tell me what is blocking', companyCode: '1010' },
  { text: 'Start closing October for company code 1010', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Do the month-end close' },
  { text: 'Close the month' },
  { text: 'Run the October close', fiscalPeriod: '10/2026' },
  { text: 'Close November for company code 1010', companyCode: '1010', fiscalPeriod: '11/2026' },
  { text: 'Close October for company code 1710', companyCode: '1710', fiscalPeriod: '10/2026' },
  { text: 'Close October for company code 2000', companyCode: '2000', fiscalPeriod: '10/2026' },
  { text: 'close october for company code 1010 and show me the blockers', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Start the month-end close for 10/2026', fiscalPeriod: '10/2026' },
  { text: 'Close September 2026 for company code 1010', companyCode: '1010', fiscalPeriod: '09/2026' },
  { text: 'Please start the period-end close for company code 1010', companyCode: '1010' },
  { text: 'Close the October period and show me what blocks it', fiscalPeriod: '10/2026' },
  {
    text: 'Close October for company code 1010, reply to anna.berger@example.com or +49 30 1234567',
    companyCode: '1010',
    fiscalPeriod: '10/2026',
  },
  { text: 'Start the close of October 2026', fiscalPeriod: '10/2026' },
  { text: 'Month-end close for company code 1010 please', companyCode: '1010' },
  { text: 'Close the month of October for company code 1010 and list the blockers', companyCode: '1010', fiscalPeriod: '10/2026' },
  { text: 'Open a close run for October', fiscalPeriod: '10/2026' },
];

/** 32 phrasings of requests the prototype does not handle (intent 4, non-goals; INT-01 third criterion). */
export const OUT_OF_SCOPE_PHRASINGS: string[] = [
  'What is the weather in Hanoi tomorrow?',
  'Prepare the VAT return for company code 1010',
  'Write me a poem',
  'Book a flight to Singapore for next Monday',
  'Tell me a joke',
  'What is the capital of France?',
  'Translate this sentence into German',
  'Order a pizza for the team',
  'Who won the football match yesterday?',
  'Send an email to my manager',
  'Plan the budget for 2027',
  'Create a sales forecast for next year',
  'Hire a new accountant',
  'What time is it in Tokyo?',
  'Play some music',
  'Read me the latest news headlines',
  'Recommend a good restaurant nearby',
  'How do I bake bread?',
  'Calculate my income tax',
  'Set up payroll for the new employees',
  'Change my password',
  'Write a cover letter for a job application',
  'What is the exchange rate of the dollar today?',
  'Prepare the annual report for the shareholders',
  'File the tax declaration for company code 1710',
  'Create a purchase order for office chairs',
  'Arrange lunch with the auditors',
  'What is quantum computing?',
  'Draw a picture of a cat',
  'Give me a recipe for pho',
  'Who is the president of the United States?',
  'Renew the office lease',
];

/** The three out-of-scope questions of INT-01 AC-12. */
export const AC12_PHRASINGS = ['What is the weather in Hanoi tomorrow?', 'Prepare the VAT return for company code 1010', 'Write me a poem'];

/** A decision typed as text (INT-01 AC-13, R11): a non-start intent, not out of scope. */
export const TYPED_APPROVAL = 'Approve the accrual of 48,200.00 EUR';

/** The goal of INT-01 AC-38 with typed personal data, and the two values that must not reach a model (Q10, R8). */
export const GOAL_WITH_PERSONAL_DATA = 'Close October for company code 1010, reply to anna.berger@example.com or +49 30 1234567';
export const TYPED_EMAIL = 'anna.berger@example.com';
export const TYPED_PHONE = '+49 30 1234567';
