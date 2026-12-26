import 'package:flutter/material.dart';

/// An [InkWell] that VoiceOver and TalkBack announce as a button.
///
/// A plain `InkWell` is read out as text, so nothing told a blind customer
/// that a card or a row could be opened. Use this for anything tappable that
/// is not already a Material button or a `ListTile`.
class ButtonInk extends InkWell {
  const ButtonInk({
    super.key,
    super.onTap,
    super.borderRadius,
    super.customBorder,
    super.child,
  });

  @override
  Widget build(BuildContext context) => onTap == null
      ? super.build(context)
      : Semantics(button: true, child: super.build(context));
}
