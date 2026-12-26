import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/models/address_parts.dart';

void main() {
  test('a county that repeats the town is not said twice', () {
    expect(
      addressParts(<String?>['5 Lake Road', 'Kisumu', 'kisumu ', null]),
      <String>['5 Lake Road', 'Kisumu'],
    );
    expect(
      addressParts(<String?>['1 Test Road', 'Ruiru', 'Kiambu', ' 00232 ']),
      <String>['1 Test Road', 'Ruiru', 'Kiambu', '00232'],
    );
    expect(addressParts(<String?>[null, '', '  ']), isEmpty);
  });
}
