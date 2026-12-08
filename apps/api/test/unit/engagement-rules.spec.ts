import {
  cleanOptionalText,
  isAllowedPhotoUrl,
  isWellFormedUnsubscribeToken,
  normalizeEmail,
  normalizeWhatsappNumber,
  whatsappNumberFromSetting,
} from '../../src/modules/engagement/engagement-rules';

describe('SPEC-12 D engagement rules', () => {
  describe('normalizeWhatsappNumber', () => {
    it.each([
      ['0712 345 678', '254712345678'],
      ['0112345678', '254112345678'],
      ['+254 712-345-678', '254712345678'],
      ['254712345678', '254712345678'],
      ['00254712345678', '254712345678'],
      ['(+44) 20 7946 0958', '442079460958'],
    ])('%s -> %s', (input, expected) => {
      expect(normalizeWhatsappNumber(input)).toBe(expected);
    });

    it.each([null, undefined, '', '   ', 'call me', '0712', '0' + '1'.repeat(16), '+0712345678'])(
      'rejects %p',
      (input) => {
        expect(normalizeWhatsappNumber(input as string | null | undefined)).toBeNull();
      },
    );
  });

  it('reads only a valid digits string from the setting', () => {
    expect(whatsappNumberFromSetting('254712345678')).toBe('254712345678');
    expect(whatsappNumberFromSetting('')).toBeNull();
    expect(whatsappNumberFromSetting(null)).toBeNull();
    expect(whatsappNumberFromSetting(254712345678)).toBeNull();
    expect(whatsappNumberFromSetting('+254712345678')).toBeNull();
  });

  it('allows https URLs and site paths only for photos', () => {
    expect(isAllowedPhotoUrl('https://cdn.example.com/a.webp')).toBe(true);
    expect(isAllowedPhotoUrl('/testimonials/jane.webp')).toBe(true);
    expect(isAllowedPhotoUrl('http://example.com/a.jpg')).toBe(false);
    expect(isAllowedPhotoUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedPhotoUrl('data:image/png;base64,AAAA')).toBe(false);
    expect(isAllowedPhotoUrl('//evil.example.com/a.jpg')).toBe(false);
    expect(isAllowedPhotoUrl('/a b.jpg')).toBe(false);
    expect(isAllowedPhotoUrl('')).toBe(false);
  });

  it('normalises emails and optional text', () => {
    expect(normalizeEmail('  Jane@Example.COM ')).toBe('jane@example.com');
    expect(cleanOptionalText('  Nairobi   CBD ')).toBe('Nairobi CBD');
    expect(cleanOptionalText('   ')).toBeNull();
    expect(cleanOptionalText(null)).toBeNull();
  });

  it('accepts only 64-hex unsubscribe tokens', () => {
    expect(isWellFormedUnsubscribeToken('a'.repeat(64))).toBe(true);
    expect(isWellFormedUnsubscribeToken('A'.repeat(64))).toBe(false);
    expect(isWellFormedUnsubscribeToken('a'.repeat(63))).toBe(false);
    expect(isWellFormedUnsubscribeToken(undefined)).toBe(false);
  });
});
