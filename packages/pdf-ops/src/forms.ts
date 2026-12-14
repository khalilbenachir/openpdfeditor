/** Form field helpers shared by apply() and the viewer. */
import type * as mupdf from 'mupdf';

/** The "on" appearance state of a check box or radio button ("Yes", "1", "Choice2"…). */
export function onState(w: mupdf.PDFWidget): string {
  let on = 'Yes';
  const n = w.getObject().get('AP').get('N');
  if (n.isDictionary()) n.forEach((_v, k) => k !== 'Off' && (on = String(k)));
  return on;
}
