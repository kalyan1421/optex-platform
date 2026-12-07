import {
  isShortMapsLink,
  parseMapsCoordinates,
} from '../../../../packages/validators/src/maps-link';

/**
 * Wave 4: the admin Branches form fills lat/lng from a pasted Google Maps
 * link. The parser lives in packages/validators so the admin runs it
 * client-side; it is tested here because the API owns the jest runner.
 */
describe('parseMapsCoordinates', () => {
  it('reads the place pin (!3d…!4d…) in preference to the camera centre (@…)', () => {
    const url =
      'https://www.google.com/maps/place/Optex+Opticians/@-1.2630000,36.8000000,17z/' +
      'data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-1.2634567!4d36.8123456!16s%2Fg%2F11';
    expect(parseMapsCoordinates(url)).toEqual({ lat: -1.2634567, lng: 36.8123456 });
  });

  it('reads @lat,lng,zoom', () => {
    expect(
      parseMapsCoordinates('https://www.google.com/maps/@-0.0917,34.768,15z?entry=ttu'),
    ).toEqual({ lat: -0.0917, lng: 34.768 });
  });

  it('reads @lat,lng without a zoom', () => {
    expect(parseMapsCoordinates('https://maps.google.com/@-4.0435,39.6682')).toEqual({
      lat: -4.0435,
      lng: 39.6682,
    });
  });

  it('reads ?q=lat,lng and URL-encoded commas', () => {
    expect(parseMapsCoordinates('https://maps.google.com/maps?q=-1.2833,36.8172&z=15')).toEqual({
      lat: -1.2833,
      lng: 36.8172,
    });
    expect(
      parseMapsCoordinates('https://www.google.com/maps/search/?api=1&query=-1.5%2C37.2'),
    ).toEqual({ lat: -1.5, lng: 37.2 });
  });

  it('accepts a bare "lat, lng" pair', () => {
    expect(parseMapsCoordinates(' -1.2921, 36.8219 ')).toEqual({ lat: -1.2921, lng: 36.8219 });
  });

  it('returns null for short links, text without coordinates and out-of-range values', () => {
    expect(parseMapsCoordinates('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
    expect(parseMapsCoordinates('https://www.google.com/maps/place/Optex+Opticians')).toBeNull();
    expect(parseMapsCoordinates('https://maps.google.com/@95.1,36.8,15z')).toBeNull();
    expect(parseMapsCoordinates('https://maps.google.com/@0,0,3z')).toBeNull();
    expect(parseMapsCoordinates('')).toBeNull();
    expect(parseMapsCoordinates(null)).toBeNull();
  });

  it('does not throw on malformed percent-escapes', () => {
    expect(parseMapsCoordinates('https://maps.google.com/%E0%A4%A/@-1.1,36.9,12z')).toEqual({
      lat: -1.1,
      lng: 36.9,
    });
  });
});

describe('isShortMapsLink', () => {
  it('detects goo.gl share links', () => {
    expect(isShortMapsLink('https://maps.app.goo.gl/AbCdEf123')).toBe(true);
    expect(isShortMapsLink('https://goo.gl/maps/xyz')).toBe(true);
    expect(isShortMapsLink('https://www.google.com/maps/@-1,36,12z')).toBe(false);
  });
});
