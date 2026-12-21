// porta de packages/contracts/src/prompts/od-next-strategy.ts:198-291,510-523.
const VETOS = [
  ['Verification or Checklist',
    /\b(?:verification|checklist)\b/i],
  ['post-Build verification or checklist',
    new RegExp(String.raw`(?:post[- ]build|after (?:completing|finishing) ` +
      String.raw`(?:the )?(?:build|design|artifact)|finished artifact)[^\n.]{0,100}` +
      String.raw`(?:verify|verification|check|checklist|review)`, 'i')],
  ['Critique or Judge', /\b(?:critique|judge)\b/i],
  ['Judge or Evidence post-processing',
    /(?:^|\n)#{1,6}\s+(?:judge|evidence)(?:\s|$)|\b(?:evidence plan|evidence bundle|artifact judge|judge score)\b/i],
  ['artifact repair or revalidation',
    /\b(?:artifact repair|repair (?:the )?(?:finished|generated) artifact|artifact revalidation|revalidate (?:the )?(?:finished|generated) artifact)\b/i],
  ['post-Build acceptance or scoring',
    /acceptanceChecklist|\b(?:quality score|completion gate|repair required)\b/i],
  ['forbidden quality section',
    new RegExp(String.raw`(?:^|\n)#{1,6}\s+(?:verification|post[- ]build ` +
      String.raw`checklist|checklist|critique|critique theater|judge|evidence|` +
      String.raw`artifact repair|artifact revalidation)(?:\s|$)`, 'i')],
  ['render-and-inspect loop',
    /\b(?:render(?:ed|ing)?[- ]and[- ]inspect|inspect[- ]after[- ]render(?:ing)?|after[- ]render(?:ing)?[- ]inspect)\b/i],
  ['fix-after-inspection loop',
    new RegExp(String.raw`\b(?:fix|repair|revise|correct)\b[^\n.]{0,80}\bafter\b` +
      String.raw`[^\n.]{0,40}\b(?:inspection|inspect(?:ing|ion)?|review)\b|` +
      String.raw`\bafter\b[^\n.]{0,40}\b(?:inspection|inspect(?:ing|ion)?|review)\b` +
      String.raw`[^\n.]{0,80}\b(?:fix|repair|revise|correct)\b`, 'i')],
  ['render inspection medium',
    new RegExp(String.raw`\b(?:screenshot|browser|DOM)\b[^\n.]{0,100}\b` +
      String.raw`(?:inspect|review|evaluate|compare|fix|repair|revise)\b|` +
      String.raw`\b(?:inspect|review|evaluate|compare|fix|repair|revise)\b` +
      String.raw`[^\n.]{0,100}\b(?:screenshot|browser|DOM)\b`, 'i')],
  ['post-Build render inspection medium',
    /\b(?:after (?:the )?(?:build|render|generation)|finished (?:artifact|output)|generated artifact)\b[^\n.]{0,100}\b(?:screenshot|browser|DOM)\b/i],
  ['render/open-review-repair loop',
    new RegExp(String.raw`\b(?:render|open)\b[\s\S]{0,80}\b(?:finished|generated)\b` +
      String.raw`[\s\S]{0,80}\b(?:artifact|output)\b[\s\S]{0,120}\b(?:inspect|review)\b` +
      String.raw`[\s\S]{0,120}\b(?:fix|repair|revise|correct)\b[\s\S]{0,80}\bdefects?\b`, 'i')],
  ['post-Build render-review loop',
    /\bafter (?:completing|finishing) (?:the )?build\b[\s\S]{0,120}\b(?:render|open)\b[\s\S]{0,120}\b(?:inspect|review)\b/i],
  ['finished-screen screenshot pass',
    new RegExp(String.raw`\b(?:create|capture|take|generate)\b[\s\S]{0,40}` +
      String.raw`\bscreenshots?\b[\s\S]{0,100}\b(?:finished|generated|every)\b` +
      String.raw`[\s\S]{0,80}\b(?:screens?|artifacts?|outputs?)\b[\s\S]{0,100}` +
      String.raw`\bvisual (?:pass|review|inspection)\b`, 'i')],
  ['render-and-screenshot test',
    /\brender[- ]and[- ]screenshot(?:s)?(?:\s+test)?\b/i],
];

export function assertShipOnWriteInstruction(value, field) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  for (const [label, pattern] of VETOS) {
    if (pattern.test(value)) throw new TypeError(`${field} contains forbidden ${label} semantics.`);
  }
}
