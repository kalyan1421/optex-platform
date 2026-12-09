import 'package:flutter/widgets.dart';

import 'phosphor.dart';

/// The app's icon vocabulary, from the Phosphor set (MIT licence).
///
/// One name per meaning, so two screens cannot pick two different glyphs for
/// "cart". Thin outline (Phosphor Light) is the default, for the airy,
/// hairline look of a big eyewear app; the filled twin marks the selected
/// state of a tab or a toggled heart.
class AppIcons {
  const AppIcons._();

  // Navigation
  static const IconData home = PhosphorIconsLight.house;
  static const IconData homeFilled = PhosphorIconsFill.house;
  static const IconData branches = PhosphorIconsLight.storefront;
  static const IconData branchesFilled = PhosphorIconsFill.storefront;
  static const IconData tryOn = PhosphorIconsLight.scanSmiley;
  static const IconData tryOnFilled = PhosphorIconsFill.scanSmiley;
  static const IconData eyeTest = PhosphorIconsLight.eye;
  static const IconData eyeTestFilled = PhosphorIconsFill.eye;
  static const IconData orders = PhosphorIconsLight.package;
  static const IconData ordersFilled = PhosphorIconsFill.package;

  // Header
  static const IconData back = PhosphorIconsLight.arrowLeft;
  static const IconData close = PhosphorIconsLight.x;
  static const IconData search = PhosphorIconsLight.magnifyingGlass;
  static const IconData bag = PhosphorIconsLight.handbag;
  static const IconData bagFilled = PhosphorIconsFill.handbag;
  static const IconData wishlist = PhosphorIconsLight.heart;
  static const IconData wishlistFilled = PhosphorIconsFill.heart;
  static const IconData account = PhosphorIconsLight.userCircle;
  static const IconData share = PhosphorIconsLight.shareNetwork;
  static const IconData notifications = PhosphorIconsLight.bell;
  static const IconData settings = PhosphorIconsLight.gear;

  // Catalogue
  static const IconData eyeglasses = PhosphorIconsLight.eyeglasses;
  static const IconData sunglasses = PhosphorIconsLight.sunglasses;
  static const IconData kids = PhosphorIconsLight.baby;
  static const IconData camera = PhosphorIconsLight.camera;
  static const IconData scan = PhosphorIconsLight.scan;
  static const IconData filter = PhosphorIconsLight.funnel;
  static const IconData sort = PhosphorIconsLight.sortAscending;
  static const IconData viewGrid = PhosphorIconsLight.squaresFour;
  static const IconData viewList = PhosphorIconsLight.rows;
  static const IconData star = PhosphorIconsFill.star;
  static const IconData notForMe = PhosphorIconsLight.thumbsDown;
  static const IconData similar = PhosphorIconsLight.cube;
  static const IconData colour = PhosphorIconsLight.eyedropper;
  static const IconData tag = PhosphorIconsLight.tag;
  static const IconData offer = PhosphorIconsLight.percent;
  static const IconData gift = PhosphorIconsLight.gift;
  static const IconData sparkle = PhosphorIconsLight.sparkle;

  // Lenses and power
  static const IconData power = PhosphorIconsLight.eyeglasses;
  static const IconData prescription = PhosphorIconsLight.fileText;
  static const IconData upload = PhosphorIconsLight.uploadSimple;
  static const IconData later = PhosphorIconsLight.clock;
  static const IconData edit = PhosphorIconsLight.pencilSimple;

  // Delivery and branches
  static const IconData delivery = PhosphorIconsLight.truck;
  static const IconData pin = PhosphorIconsLight.mapPin;
  static const IconData locate = PhosphorIconsLight.crosshair;
  static const IconData directions = PhosphorIconsLight.navigationArrow;
  static const IconData map = PhosphorIconsLight.mapTrifold;
  static const IconData phone = PhosphorIconsLight.phone;
  static const IconData clock = PhosphorIconsLight.clock;
  static const IconData calendar = PhosphorIconsLight.calendarBlank;

  // Trust and help
  static const IconData shield = PhosphorIconsLight.shieldCheck;
  static const IconData returns = PhosphorIconsLight.arrowsClockwise;
  static const IconData receipt = PhosphorIconsLight.receipt;
  static const IconData chat = PhosphorIconsLight.chatCircleDots;
  static const IconData whatsapp = PhosphorIconsLight.whatsappLogo;
  static const IconData help = PhosphorIconsLight.question;
  static const IconData info = PhosphorIconsLight.info;
  static const IconData warning = PhosphorIconsLight.warning;
  static const IconData wallet = PhosphorIconsLight.wallet;
  static const IconData user = PhosphorIconsLight.user;

  // Controls
  static const IconData chevronRight = PhosphorIconsLight.caretRight;
  static const IconData arrowRight = PhosphorIconsLight.arrowRight;
  static const IconData chevronDown = PhosphorIconsLight.caretDown;
  static const IconData check = PhosphorIconsLight.check;
  static const IconData checkCircle = PhosphorIconsFill.checkCircle;
  static const IconData trash = PhosphorIconsLight.trash;
  static const IconData plus = PhosphorIconsLight.plus;
  static const IconData minus = PhosphorIconsLight.minus;
  static const IconData refresh = PhosphorIconsLight.arrowClockwise;
  static const IconData offline = PhosphorIconsLight.cloudSlash;
}
