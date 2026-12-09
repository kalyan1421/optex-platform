import 'package:flutter/widgets.dart';

import 'phosphor.dart';

/// The app's icon vocabulary, from the Phosphor set (MIT licence).
///
/// One name per meaning, so two screens cannot pick two different glyphs for
/// "cart". Thin outline is the default; the filled twin marks the selected
/// state of a tab or a toggled heart.
class AppIcons {
  const AppIcons._();

  // Navigation
  static const IconData home = PhosphorIconsRegular.house;
  static const IconData homeFilled = PhosphorIconsFill.house;
  static const IconData branches = PhosphorIconsRegular.storefront;
  static const IconData branchesFilled = PhosphorIconsFill.storefront;
  static const IconData tryOn = PhosphorIconsRegular.scanSmiley;
  static const IconData tryOnFilled = PhosphorIconsFill.scanSmiley;
  static const IconData eyeTest = PhosphorIconsRegular.eye;
  static const IconData eyeTestFilled = PhosphorIconsFill.eye;
  static const IconData orders = PhosphorIconsRegular.package;
  static const IconData ordersFilled = PhosphorIconsFill.package;

  // Header
  static const IconData back = PhosphorIconsRegular.arrowLeft;
  static const IconData close = PhosphorIconsRegular.x;
  static const IconData search = PhosphorIconsRegular.magnifyingGlass;
  static const IconData bag = PhosphorIconsRegular.handbag;
  static const IconData bagFilled = PhosphorIconsFill.handbag;
  static const IconData wishlist = PhosphorIconsRegular.heart;
  static const IconData wishlistFilled = PhosphorIconsFill.heart;
  static const IconData account = PhosphorIconsRegular.userCircle;
  static const IconData share = PhosphorIconsRegular.shareNetwork;
  static const IconData notifications = PhosphorIconsRegular.bell;
  static const IconData settings = PhosphorIconsRegular.gear;

  // Catalogue
  static const IconData eyeglasses = PhosphorIconsRegular.eyeglasses;
  static const IconData sunglasses = PhosphorIconsRegular.sunglasses;
  static const IconData kids = PhosphorIconsRegular.baby;
  static const IconData camera = PhosphorIconsRegular.camera;
  static const IconData scan = PhosphorIconsRegular.scan;
  static const IconData filter = PhosphorIconsRegular.funnel;
  static const IconData sort = PhosphorIconsRegular.sortAscending;
  static const IconData viewGrid = PhosphorIconsRegular.squaresFour;
  static const IconData viewList = PhosphorIconsRegular.rows;
  static const IconData star = PhosphorIconsFill.star;
  static const IconData notForMe = PhosphorIconsRegular.thumbsDown;
  static const IconData similar = PhosphorIconsRegular.cube;
  static const IconData colour = PhosphorIconsRegular.eyedropper;
  static const IconData tag = PhosphorIconsRegular.tag;
  static const IconData offer = PhosphorIconsRegular.percent;
  static const IconData gift = PhosphorIconsRegular.gift;
  static const IconData sparkle = PhosphorIconsRegular.sparkle;

  // Lenses and power
  static const IconData power = PhosphorIconsRegular.eyeglasses;
  static const IconData prescription = PhosphorIconsRegular.fileText;
  static const IconData upload = PhosphorIconsRegular.uploadSimple;
  static const IconData later = PhosphorIconsRegular.clock;
  static const IconData edit = PhosphorIconsRegular.pencilSimple;

  // Delivery and branches
  static const IconData delivery = PhosphorIconsRegular.truck;
  static const IconData pin = PhosphorIconsRegular.mapPin;
  static const IconData locate = PhosphorIconsRegular.crosshair;
  static const IconData directions = PhosphorIconsRegular.navigationArrow;
  static const IconData map = PhosphorIconsRegular.mapTrifold;
  static const IconData phone = PhosphorIconsRegular.phone;
  static const IconData clock = PhosphorIconsRegular.clock;
  static const IconData calendar = PhosphorIconsRegular.calendarBlank;

  // Trust and help
  static const IconData shield = PhosphorIconsRegular.shieldCheck;
  static const IconData returns = PhosphorIconsRegular.arrowsClockwise;
  static const IconData receipt = PhosphorIconsRegular.receipt;
  static const IconData chat = PhosphorIconsRegular.chatCircleDots;
  static const IconData whatsapp = PhosphorIconsRegular.whatsappLogo;
  static const IconData help = PhosphorIconsRegular.question;
  static const IconData info = PhosphorIconsRegular.info;
  static const IconData warning = PhosphorIconsRegular.warning;
  static const IconData wallet = PhosphorIconsRegular.wallet;
  static const IconData user = PhosphorIconsRegular.user;

  // Controls
  static const IconData chevronRight = PhosphorIconsRegular.caretRight;
  static const IconData chevronDown = PhosphorIconsRegular.caretDown;
  static const IconData check = PhosphorIconsRegular.check;
  static const IconData checkCircle = PhosphorIconsFill.checkCircle;
  static const IconData trash = PhosphorIconsRegular.trash;
  static const IconData plus = PhosphorIconsRegular.plus;
  static const IconData minus = PhosphorIconsRegular.minus;
  static const IconData refresh = PhosphorIconsRegular.arrowClockwise;
  static const IconData offline = PhosphorIconsRegular.cloudSlash;
}
