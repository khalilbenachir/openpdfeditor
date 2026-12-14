import { describe, expect, it } from 'vitest';
import { webFontId } from './realFonts';

describe('webFontId', () => {
  const f = (name: string, bold = false) => webFontId({ name, bold, italic: false });
  it('turns PDF font names into Fontsource ids and weights', () => {
    expect(f('ABCDEF+Poppins-SemiBold')).toEqual({ id: 'poppins', weight: 600 });
    expect(f('OpenSans-Regular')).toEqual({ id: 'open-sans', weight: 400 });
    expect(f('PlayfairDisplay-ExtraBol')).toEqual({ id: 'playfair-display', weight: 800 });
    expect(f('Roboto,Bold')).toEqual({ id: 'roboto', weight: 700 });
    expect(f('Montserrat', true)).toEqual({ id: 'montserrat', weight: 700 });
  });
  it('skips fonts that are not free to load', () => {
    expect(f('Calibri')).toBeNull();
    expect(f('ABCDEF+Calibri-Bold')).toBeNull();
    expect(f('ArialMT')).toBeNull();
    expect(f('Helvetica-Bold')).toBeNull();
    expect(f('TimesNewRomanPSMT')).toBeNull();
  });
});
