/// Every user-visible string in the catalog slice.
///
/// SPEC-11's M1 exit criteria call for externalised strings — English only
/// ships, but no literals buried in widgets, so adding a locale later is a
/// translation file rather than a refactor. There is no `flutter_localizations`
/// or ARB pipeline in `pubspec.yaml` (which this slice may not edit), so this
/// is a plain constants class: the right shape, one dependency short of being
/// a real localisation. Swapping it for generated `AppLocalizations` later is
/// a mechanical find-and-replace.
class CatalogStrings {
  const CatalogStrings._();

  // ── Screens ──────────────────────────────────────────────────────────────
  static const String shopTitle = 'All frames';
  static const String searchTitle = 'Search';
  static const String productTitle = 'Frame';

  // ── Home ─────────────────────────────────────────────────────────────────
  static String greetingFor(String firstName) => 'Hi, $firstName';

  /// A catalogue value (gender, material, shape) as a label. Stored values are
  /// often lower case ("women", "unisex"); labels start with a capital.
  static String facetLabel(String value) {
    final String v = value.trim();
    return v.isEmpty ? v : '${v[0].toUpperCase()}${v.substring(1)}';
  }

  static const String greetingSignedOut = 'Karibu to Optex';
  static const String greetingSubSignedIn = 'What are we looking for today?';
  static const String greetingSubSignedOut =
      'Frames, eye tests and care in one place';
  static const String openAccount = 'Your account';
  static const String signIn = 'Sign in';
  static const String searchPill = 'Search frames, brands and styles';
  static String searchPillFor(String category) =>
      'Search ${category.toLowerCase()}';
  static const String searchByCamera = 'Try frames on with your camera';

  static String bannerPosition(int index, int count) =>
      'Promotion $index of $count';

  // ── Home campaign: built-in banners, promo strip, tiles ─────────────────
  // Shown when no banner has been uploaded in admin (Promotions). Every
  // figure in them comes from live data. The eye test is paid at the branch
  // (owner, 2026-12-10), so nothing calls it free.
  static const String storyFramesKicker = 'Eyeglasses';
  static const String storyFramesTitle = 'Frames for\nevery face';
  static String storyFramesBody(int count, String fromPrice) =>
      '$count styles, from $fromPrice';
  static const String storyFramesCta = 'Shop frames';
  static const String storyTryOnKicker = 'Live try-on';
  static const String storyTryOnTitle = 'See it on you\nbefore you buy';
  static const String storyTryOnBody = 'Point your camera and swipe frames';
  static const String storyTryOnCta = 'Try on now';
  static const String storyEyeKicker = 'Eye care';
  static const String storyEyeTitle = 'Eye tests at a\nbranch near you';
  static const String storyEyeBody = 'Book online, pay at the branch';
  static const String storyEyeCta = 'Book a slot';
  static const String storyKidsKicker = 'Kids';
  static const String storyKidsTitle = 'Little faces,\nbig style';
  static const String storyKidsBody = 'Frames sized for children';
  static const String storyKidsCta = 'Shop kids';

  static String promoFreeDelivery(String amount) =>
      'Free delivery over $amount';
  static String promoFlatDelivery(String amount) => 'Delivery for $amount';
  static const String promoDeliveryBody = 'Straight to your door';
  static const String promoPickupTitle = 'Collect at a branch';
  static const String promoPickupBody = 'Choose your branch at checkout';
  static const String promoPowerTitle = 'Add your power later';
  static const String promoPowerBody = 'Order now, send the prescription after';

  static const String shopByNeed = 'Shop by category';
  static const String shopByNeedSubtitle = 'Pick a category to narrow it down';
  static const String tryOnTile = 'Try on';
  static const String shopByShape = 'Shop by shape';
  static const String shopByShapeSubtitle = 'Find the outline that suits you';
  static String shapeCount(int n) => n == 1 ? '1 style' : '$n styles';
  static const String campaignTryOnTitle = 'Find your fit\nin seconds';
  static const String campaignTryOnBody =
      'See how each pair sits on your face, live, before it goes in your bag.';
  static const String trendingNow = 'Trending now';
  static const String trendingSubtitle = 'The frames customers are loving';
  static const String newIn = 'New in';
  static const String newInSubtitle = 'The newest frames in the collection';
  static const String ourPicks = 'Our picks';
  static const String ourPicksSubtitle = 'Chosen by the Optex team';
  static const String seeAll = 'See all';
  static const String noCategories = 'Categories are on their way';
  static const String noCategoriesBody =
      'Our collection is being set up. Please check back shortly.';

  static const String tryOnPromoCta = 'Start try-on';
  // The eye test is paid at the branch (owner, 2026-12-10); the amount is set
  // per consultation type in admin and shown only when it is above zero.
  static const String eyeTestTitle = 'Book an eye test';
  static const String eyeTestCta = 'Book a test';
  static const String visitBranchTitle = 'Visit a branch';
  static const String visitBranchBody =
      'See frames in person and talk to our team.';
  static const String visitBranchCta = 'Find a branch';
  static const String testimonialsTitle = 'What our customers say';
  static String testimonialStars(int rating) => '$rating out of 5 stars';

  // ── Category sheet ───────────────────────────────────────────────────────
  static const String sheetFor = 'Who is it for?';
  static const String sheetShape = 'Frame shape';
  static String seeEverything(String category) => 'See all $category';
  static const String sheetFacetsFailed =
      "We couldn't load the options for this category.";

  // ── Lists ────────────────────────────────────────────────────────────────
  static const String sort = 'Sort';
  static const String filter = 'Filter';
  static const String view = 'View';
  static const String sortSheetTitle = 'Sort by';
  static const String viewSheetTitle = 'View as';
  static const String viewGrid = 'Grid';
  static const String viewGridBody = 'Two frames side by side';
  static const String viewList = 'List';
  static const String viewListBody = 'One large frame at a time';
  static String resultCount(int total) =>
      total == 1 ? '1 result' : '$total results';
  static String filtersApplied(int n) =>
      n == 1 ? 'Filter, 1 applied' : 'Filter, $n applied';
  static const String clearAll = 'Clear all';
  static const String clearFilters = 'Clear filters';
  static const String apply = 'Apply';
  static String showResults(int n) =>
      n == 1 ? 'Show 1 result' : 'Show $n results';
  static const String noProducts = 'No frames match these filters';
  static const String noProductsBody = 'Try removing a filter or two.';
  static const String emptyCatalogue = 'Nothing here just yet';
  static const String emptyCatalogueBody =
      'New styles are added often. Please check back soon.';
  static const String emptyCategory = 'Nothing in this category yet';
  static const String emptyCategoryBody =
      'New styles are added often. Please check back soon.';
  static const String endOfList = "That's everything for now.";
  static const String loadMoreFailed = "We couldn't load more frames.";
  static const String retry = 'Try again';
  static const String removeFilter = 'Remove filter';

  // ── Filters ──────────────────────────────────────────────────────────────
  static const String filtersTitle = 'Filters';
  static const String filterCategory = 'Category';
  static const String filterBrand = 'Brand';
  static const String filterShape = 'Frame shape';
  static const String filterGender = 'For';
  static const String filterMaterial = 'Material';
  static const String filterPrice = 'Price';
  static const String filterAny = 'Any';
  static const String filterOneAtATime = 'Choose one';
  static const String facetSampleNote =
      'These options come from a sample of the collection.';
  static const String closeFilters = 'Close filters';

  static const String priceAny = 'Any price';
  static const String priceUnder10k = 'Under KSh 10,000';
  static const String price10kTo20k = 'KSh 10,000 – 19,999';
  static const String price20kTo30k = 'KSh 20,000 – 29,999';
  static const String priceOver30k = 'KSh 30,000 and above';

  static const String sortNewest = 'Newest first';
  static const String sortPriceAsc = 'Price: low to high';
  static const String sortPriceDesc = 'Price: high to low';
  static const String sortFeatured = 'Our picks first';

  // ── Search ───────────────────────────────────────────────────────────────
  static const String searchHint = 'Search frames, brands and styles';
  static const String searchBrowseCategories = 'Browse by category';
  static const String searchRecent = 'Recent searches';
  static const String searchRecentClear = 'Clear';
  static const String searchBrowseShapes = 'Shop by shape';
  static String searchFill(String term) => 'Search for $term';
  static const String searchPrompt = 'What are you looking for?';
  static const String searchPromptBody =
      'Search by frame name or brand. Results update as you type.';
  static String searchNoResults(String term) => 'No results for “$term”';
  static const String searchNoResultsBody =
      'Check the spelling, or try something broader like a brand or a shape.';
  static const String searchClear = 'Clear search';

  // ── Product card ─────────────────────────────────────────────────────────
  static const String tryOn = 'Try on';
  static const String outOfStock = 'Out of stock';
  static String ratingLabel(double average, int count) =>
      'Rated ${average.toStringAsFixed(1)} out of 5 from '
      '${reviewCount(count)}';

  // ── Product detail ───────────────────────────────────────────────────────
  static const String share = 'Share';
  static String shareText(String name, String url) =>
      'Have a look at $name on Optex: $url';
  static const String compare = 'Compare';
  static const String comparing = 'Comparing';
  static const String askWhatsApp = 'Ask on WhatsApp';
  static String whatsAppMessage(String name) =>
      'Hello Optex, I have a question about $name.';
  static String photoPosition(int index, int count) => 'Photo $index of $count';

  static const String aboutFrame = 'About this frame';
  static const String detailBrand = 'Brand';
  static const String detailShape = 'Shape';
  static const String detailColour = 'Colour';
  static const String detailSize = 'Size';
  static const String detailMaterial = 'Material';
  static const String detailGender = 'For';
  static const String detailSku = 'Product code';

  static const String deliveryTitle = 'Delivery and collection';
  static String deliveryFlat(String fee) => 'Delivered to your door for $fee';
  static String deliveryFreeOver(String threshold) =>
      'Free delivery on orders of $threshold or more';
  static const String deliveryByCounty =
      'Delivery fees depend on your county. You will see the exact fee '
      'at checkout.';
  static const String pickupFree = 'Free collection from any Optex branch';
  static const String deliveryFailed =
      "We couldn't load delivery details just now.";

  static const String inPersonTitle = 'See it in person';
  static const String inPersonBody =
      'Visit an Optex branch to try frames on and ask our team anything.';
  static const String inPersonCta = 'Find a branch';

  static const String productDetails = 'Product details';
  static const String description = 'Description';
  static const String noDescription =
      'No description has been added for this frame yet.';
  static const String relatedProducts = 'You may also like';
  static const String noRelated = 'Nothing similar yet';
  static const String noRelatedBody =
      'This is the only frame in its category right now.';

  static String framePrice(String price) => 'Frame $price';
  static String lensPrice(String price) => '+ lenses $price';
  static const String lensesIncluded = '+ lenses included';
  static const String chooseLenses = 'Choose lenses';
  static const String addFrameOnly = 'Add frame only';
  static const String lensIncomplete =
      'Tell us about your prescription to finish choosing lenses.';
  static const String addedTitle = 'Added to your bag';
  static String addedBody(String name) => '$name is in your bag.';
  static String addedWithLensBody(String name, String lens) =>
      '$name with $lens lenses is in your bag.';
  static const String keepBrowsing = 'Keep browsing';
  static const String viewBag = 'View bag';

  static const String addToCart = 'Add to bag';
  static const String outOfStockNotice = 'This frame is out of stock.';
  static const String unavailableNotice = 'This frame is no longer available.';
  static const String stockUnknownNotice =
      'We confirm availability when you check out.';
  static String lowStockNotice(int remaining) =>
      'Only $remaining left in stock.';
  static const String inStockNotice = 'In stock';
  static const String productNotFound = 'We couldn’t find that frame';
  static const String productNotFoundBody =
      'It may have been taken out of the collection.';
  static const String backToShop = 'Browse frames';
  static const String imageUnavailable = 'Photo coming soon';

  // ── Category ─────────────────────────────────────────────────────────────
  static const String categoryNotFound = 'We couldn’t find that category';
  static const String categoryNotFoundBody =
      'It may have been renamed or removed. Every frame is still in the shop.';

  // ── Commerce hand-off ────────────────────────────────────────────────────
  static const String cartNotWired =
      'Adding to the bag is not available in this build.';

  // ── Wishlist ─────────────────────────────────────────────────────────────
  static const String wishlistAdded = 'Saved to your wishlist';
  static const String wishlistRemoved = 'Removed from your wishlist';
  static const String wishlistAddTooltip = 'Save to wishlist';
  static const String wishlistRemoveTooltip = 'Remove from wishlist';

  // ── Reviews ──────────────────────────────────────────────────────────────
  static const String reviews = 'Ratings and reviews';
  static const String noReviewsYet = 'No reviews yet';
  static String reviewCount(int count) =>
      count == 1 ? '1 review' : '$count reviews';
  static String basedOn(int count) => 'Based on ${reviewCount(count)}';
  static String histogramSample(int shown) =>
      'Bars show the latest ${reviewCount(shown)}.';
  static String starRow(int stars, int count) =>
      '$stars stars, ${reviewCount(count)}';
  static String seeAllReviews(int count) => 'See all ${reviewCount(count)}';
  static const String noReviews = 'No reviews yet';
  static const String noReviewsBody =
      'Bought this frame? Be the first to say how it fits.';
  static const String writeReview = 'Write a review';
  static const String reviewAuthor = 'Optex customer';
  static const String verifiedPurchase = 'Verified purchase';
  static const String optexReply = 'Reply from Optex';
  static const String reviewSheetTitle = 'Your review';
  static const String reviewRatingPrompt = 'How would you rate it?';
  static const String reviewBodyHint =
      'What did you like or dislike? (optional)';
  static const String reviewSubmit = 'Send review';
  static const String reviewSubmitted =
      'Asante! Your review will appear once our team has checked it.';
  static const String reviewPickRating = 'Choose a star rating first.';
  static const String reviewsLoadFailed = "Reviews couldn't be loaded.";
  static String starTooltip(int i) => i == 1 ? '1 star' : '$i stars';
}
