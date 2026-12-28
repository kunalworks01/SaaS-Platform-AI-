/* Declarative catalog & preset data for the Freeternity Homepage Layout Builder */
(function (global) {
  "use strict";

  const CATEGORIES = [
    { id: "hero", label: "Hero & Visual Banners", short: "Hero & Banners", desc: "Capture attention in the first fold with full-bleed visuals, carousels, splits, and video." },
    { id: "merchandising", label: "Product & Collection Merchandising", short: "Merchandising", desc: "Turn browsers into buyers with shoppable grids, category cards, galleries, and variant pickers." },
    { id: "storytelling", label: "Content, Storytelling & Trust", short: "Storytelling & Trust", desc: "Build brand confidence through rich copy, trust icons, bento collages, and expandable FAQs." },
    { id: "conversion", label: "Conversion & Navigation", short: "Conversion", desc: "Capture subscribers and leads, embed store pages, or drop in bespoke HTML, CSS, or Liquid widgets." }
  ];

  const WIDGETS = [
    // 1. Hero & Visual Banners
    {
      type: "image-banner",
      cat: "hero",
      icon: "🖼️",
      name: "Image banner",
      short: "Full-width banner with overlay, heading & CTAs",
      desc: "A full-width banner with options for background image(s), text overlay, heading, and call-to-action (CTA) buttons.",
      defaults: () => ({
        heading: "Crafted for Every Occasion",
        subheading: "Explore our new season drops — UPI, COD & express dispatch across India.",
        imageUrl: "",
        gradient: "linear-gradient(120deg,#0b1b33,#9a3412 58%,#be185d)",
        overlayOpacity: 35,
        align: "center",
        primaryLabel: "Shop Collection",
        secondaryLabel: "Explore Story"
      })
    },
    {
      type: "slideshow",
      cat: "hero",
      icon: "🎞️",
      name: "Slideshow",
      short: "Rotating banner carousel with controls",
      desc: "A rotating carousel of multiple image banners with customizable slide transitions and controls.",
      defaults: () => ({
        transition: "slide",
        autoPlay: true,
        showControls: true,
        slides: [
          { heading: "Festive New Arrivals", caption: "Handpicked bestsellers ready to ship today", cta: "Shop Now", bg: "linear-gradient(125deg,#c2410c,#be185d)" },
          { heading: "Prepaid UPI Rewards", caption: "Extra 5% instant savings on online checkout", cta: "Claim Offer", bg: "linear-gradient(125deg,#0b1b33,#047857)" },
          { heading: "Combo Value Packs", caption: "Bundle favourites and save up to 20%", cta: "View Combos", bg: "linear-gradient(125deg,#5b21b6,#be185d)" }
        ]
      })
    },
    {
      type: "image-with-text",
      cat: "hero",
      icon: "◫",
      name: "Image with text",
      short: "Split-screen photo + structured text & CTA",
      desc: "A split-screen layout placing an image on one side and structured text and buttons on the other.",
      defaults: () => ({
        position: "left",
        heading: "Made with Pride, Delivered Fast",
        body: "Highlight your story, craft quality, or flagship offer beside a crisp lifestyle photo and a direct action button.",
        ctaLabel: "Read Our Story",
        imageUrl: "",
        bg: "linear-gradient(135deg,#ff6b1a,#7c5cff)",
        emoji: "✨"
      })
    },
    {
      type: "video",
      cat: "hero",
      icon: "▶️",
      name: "Video",
      short: "Hosted MP4, YouTube, or Vimeo embed",
      desc: "Embeds a background or playable video (store-hosted MP4, YouTube, or Vimeo) directly on the homepage.",
      defaults: () => ({
        source: "youtube",
        url: "",
        mode: "playable",
        title: "See Our Collection in Motion",
        caption: "Supports store-hosted MP4 uploads, YouTube, or Vimeo links."
      })
    },

    {
      type: "promo-strip",
      cat: "hero",
      icon: "✦",
      name: "Promo strip",
      short: "Scrolling marquee of offers & announcements",
      desc: "A scrolling marquee strip of short offers (free delivery, coupon codes, festive deals) above the hero content.",
      defaults: () => ({
        items: [
          { text: "Fast dispatch on every order", icon: "📦" },
          { text: "Direct WhatsApp & SMS updates", icon: "💬" },
          { text: "Order directly — zero middlemen", icon: "🛍️" }
        ]
      })
    },
    {
      type: "countdown-timer",
      cat: "hero",
      icon: "⏳",
      name: "Countdown timer",
      short: "Live countdown to a sale or launch end time",
      desc: "A live countdown that creates urgency for a sale, festive offer, or launch window, with a shop-now button.",
      defaults: () => ({
        heading: "Limited-Time Offer",
        subtext: "Edit this timer date and copy before publishing to your live store.",
        targetDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 19),
        ctaLabel: "Shop Now"
      })
    },

    // 2. Product & Collection Merchandising
    {
      type: "featured-collection",
      cat: "merchandising",
      icon: "🛍️",
      name: "Featured collection",
      short: "Grid or slider from a chosen collection",
      desc: "Displays a grid or slider of products from a chosen collection with quick Add to cart.",
      defaults: () => ({
        title: "Featured Collection",
        collection: "Bestsellers",
        layout: "grid",
        columns: 3,
        showAdd: true
      })
    },
    {
      type: "collection-list",
      cat: "merchandising",
      icon: "🗂️",
      name: "Collection list",
      short: "Multiple category cards shoppers can click",
      desc: "Showcases multiple product categories and collections as clickable visual cards.",
      defaults: () => ({
        title: "Shop by Category",
        columns: 4,
        items: [
          { name: "New Arrivals", count: "24 items", bg: "linear-gradient(135deg,#c2410c,#ff8a3d)" },
          { name: "Bestsellers", count: "18 items", bg: "linear-gradient(135deg,#047857,#0bb4a6)" },
          { name: "Value Combos", count: "12 items", bg: "linear-gradient(135deg,#5b21b6,#7c5cff)" },
          { name: "Festive Picks", count: "30 items", bg: "linear-gradient(135deg,#0b1b33,#be185d)" }
        ]
      })
    },
    {
      type: "featured-product",
      cat: "merchandising",
      icon: "⭐",
      name: "Featured product",
      short: "Single product gallery, variants & Add to cart",
      desc: "Highlights a single product directly on the homepage complete with an image gallery, variant picker, and Add to cart button.",
      defaults: () => ({
        productIndex: 0,
        badge: "Spotlight Pick",
        showGallery: true,
        showVariants: true
      })
    },

    {
      type: "bestsellers",
      cat: "merchandising",
      icon: "🔥",
      name: "Bestsellers",
      short: "Auto top-rated products from your live catalog",
      desc: "Automatically surfaces your top sellers — highest rated and most reviewed products first — straight from your live catalog.",
      defaults: () => ({
        title: "Bestsellers",
        limit: 4,
        showAdd: true
      })
    },
    {
      type: "new-arrivals",
      cat: "merchandising",
      icon: "🆕",
      name: "New arrivals",
      short: "Your newest products, newest first",
      desc: "Your latest products in the order you added them, perfect for fresh drops and seasonal launches.",
      defaults: () => ({
        title: "New Arrivals",
        limit: 4,
        showAdd: true
      })
    },
    {
      type: "product-tabs",
      cat: "merchandising",
      icon: "🗂️",
      name: "Product tabs",
      short: "Category tabs shoppers can switch between",
      desc: "Tabbed browsing by category — shoppers tap a category tab to see its products without leaving the page.",
      defaults: () => ({
        title: "Shop by Category",
        showAdd: true
      })
    },
    {
      type: "price-list",
      cat: "merchandising",
      icon: "🧾",
      name: "Price list",
      short: "Compact menu-style list with prices & Add",
      desc: "A compact, menu-style price list (great for kiranas, cafes, salons and services) with one-tap Add on every row.",
      defaults: () => ({
        title: "Today's Price List",
        limit: 6,
        showAdd: true
      })
    },

    // 3. Content, Storytelling & Trust
    {
      type: "rich-text",
      cat: "storytelling",
      icon: "📝",
      name: "Rich text",
      short: "Aligned headline, story copy & CTA button",
      desc: "A simple, centered or aligned block for headlines, paragraphs, and buttons (ideal for brand mission statements).",
      defaults: () => ({
        align: "center",
        eyebrow: "Our Promise",
        heading: "Honest Quality. Direct From Our Store.",
        body: "Share your mission statement, seasonal launch note, or brand promise with clean typography and one focused action.",
        ctaLabel: "Explore All Products"
      })
    },
    {
      type: "multicolumn",
      cat: "storytelling",
      icon: "▥",
      name: "Multicolumn",
      short: "Flexible icon/heading grid for trust & reviews",
      desc: "A flexible grid of columns that can hold icons/images, headings, and short descriptions (e.g. Free Shipping, Easy Returns, or reviews).",
      defaults: () => ({
        title: "Why Shoppers Love Us",
        columns: 3,
        items: [
          { icon: "🚚", heading: "Free Shipping", text: "Fast doorstep delivery across eligible orders above ₹999." },
          { icon: "↩️", heading: "Easy Returns", text: "Hassle-free 7-day exchanges and quick replacement support." },
          { icon: "⭐", heading: "4.9/5 Verified Reviews", text: "Rated highly for authentic quality, packing & timely updates." }
        ]
      })
    },
    {
      type: "multirow",
      cat: "storytelling",
      icon: "☰",
      name: "Multirow",
      short: "Alternating image-with-text story rows",
      desc: "Stacks alternating Image with text rows cleanly down the page for deeper product storytelling.",
      defaults: () => ({
        heading: "The Details That Matter",
        rows: [
          { title: "Curated With Care", text: "Every item passes quality checks before it reaches your cart.", cta: "See Quality", emoji: "🧵", bg: "linear-gradient(135deg,#0b1b33,#33507e)" },
          { title: "Flexible Payments", text: "Pay via UPI, cards, Cash on Delivery, or store Khata.", cta: "View Options", emoji: "₹", bg: "linear-gradient(135deg,#047857,#0bb4a6)" }
        ]
      })
    },
    {
      type: "collage",
      cat: "storytelling",
      icon: "🧩",
      name: "Collage",
      short: "Asymmetrical bento grid of mixed media",
      desc: "A stylized, asymmetrical bento-box-style grid combining images, products, collections, and videos.",
      defaults: () => ({
        title: "Curated Lookbook Collage",
        tiles: [
          { kind: "Image", label: "Signature Drop", bg: "linear-gradient(135deg,#be185d,#c2410c)" },
          { kind: "Product", label: "Top Rated Pick", bg: "linear-gradient(135deg,#0b1b33,#4338ca)" },
          { kind: "Video", label: "Behind the Scenes", bg: "linear-gradient(135deg,#047857,#0f766e)" }
        ]
      })
    },
    {
      type: "faq",
      cat: "storytelling",
      icon: "❓",
      name: "Collapsible content (FAQ)",
      short: "Expandable accordion rows for FAQs & shipping",
      desc: "Expandable accordion rows ideal for frequently asked questions, shipping timelines, or care details.",
      defaults: () => ({
        title: "Frequently Asked Questions",
        items: [
          { q: "How long does delivery take?", a: "Orders dispatch within 24 hours and arrive in 2–5 business days with SMS tracking." },
          { q: "Can I pay via UPI or Cash on Delivery?", a: "Yes — pay safely via GPay, PhonePe, Paytm UPI, cards, Razorpay, or COD." },
          { q: "What is your return policy?", a: "Unused items can be exchanged within 7 days of delivery." }
        ]
      })
    },

    {
      type: "testimonials",
      cat: "storytelling",
      icon: "💬",
      name: "Testimonials",
      short: "Customer reviews & quotes in cards",
      desc: "Customer quotes and star ratings in friendly cards — social proof that turns first-time visitors into buyers.",
      defaults: () => ({
        title: "Loved by Our Customers",
        items: [
          { name: "Sunita Sharma", text: "Ordered on Monday, delivered Wednesday. Quality better than the market rate!", rating: "★★★★★" },
          { name: "Rakesh Verma", text: "Prices are honest and delivery tracking on SMS is really handy.", rating: "★★★★★" },
          { name: "Anjali Nair", text: "My go-to store now — fresh stock and quick replies on chat.", rating: "★★★★☆" }
        ]
      })
    },
    {
      type: "stats-counter",
      cat: "storytelling",
      icon: "📈",
      name: "Stats counter",
      short: "Big proof numbers (sales, customers, rating)",
      desc: "Bold numbers that prove your track record — festive sales growth, repeat customers, average rating, orders delivered.",
      defaults: () => ({
        title: "Our Numbers Speak",
        items: [
          { value: "+38%", label: "festive-season growth" },
          { value: "4.8★", label: "average customer rating" },
          { value: "3×", label: "repeat weekly customers" }
        ]
      })
    },
    {
      type: "gallery",
      cat: "storytelling",
      icon: "🖼️",
      name: "Gallery",
      short: "Grid of lookbook / product photos",
      desc: "A clean photo grid for lookbooks, shop photos, or product-in-life shots that sells the lifestyle around your products.",
      defaults: () => ({
        title: "From Our Shop to Your Home",
        tiles: [
          { label: "Fresh Stock", emoji: "✨", bg: "linear-gradient(135deg,#c2410c,#ff8a3d)" },
          { label: "Customer Favourite", emoji: "⭐", bg: "linear-gradient(135deg,#047857,#0bb4a6)" },
          { label: "Made to Order", emoji: "🧵", bg: "linear-gradient(135deg,#5b21b6,#7c5cff)" },
          { label: "Visit Us", emoji: "🏪", bg: "linear-gradient(135deg,#0b1b33,#33507e)" }
        ]
      })
    },

    // 4. Conversion & Navigation
    {
      type: "email-signup",
      cat: "conversion",
      icon: "✉️",
      name: "Email signup",
      short: "Newsletter form with custom heading & subtext",
      desc: "A dedicated newsletter subscription form with a customizable heading, subtext, and instant confirmation.",
      defaults: () => ({
        heading: "Get Early Access to Drops & Offers",
        subtext: "Join our list for festive previews and subscriber-only coupons. No spam, ever.",
        placeholder: "Enter your email address",
        buttonLabel: "Subscribe"
      })
    },
    {
      type: "contact-form",
      cat: "conversion",
      icon: "📬",
      name: "Contact form",
      short: "Embedded Name, Email, Phone & Comment lead form",
      desc: "An embedded inquiry form (Name, Email, Phone, Comment) to capture leads directly on the homepage.",
      defaults: () => ({
        heading: "Have a Question or Bulk Order?",
        subtext: "Send your inquiry directly from the homepage — our team replies promptly.",
        submitLabel: "Send Inquiry",
        showPhone: true
      })
    },
    {
      type: "page",
      cat: "conversion",
      icon: "📄",
      name: "Page",
      short: "Pull in content from an existing store page",
      desc: "Pulls in the content of an existing store page onto the homepage without duplicating edits.",
      defaults: () => ({
        heading: "Store Page Embed",
        pageKey: "about"
      })
    },
    {
      type: "custom-liquid",
      cat: "conversion",
      icon: "</>",
      name: "Custom Liquid",
      short: "Bespoke HTML, CSS & Liquid code block",
      desc: "A blank code block where you can paste custom HTML, CSS, or Liquid snippets for bespoke widgets (sandboxed preview).",
      defaults: () => ({
        title: "Custom Promo Strip",
        code: `<style>\n  body{margin:0;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:linear-gradient(90deg,#0b1b33,#9a3412);color:#fff;text-align:center}\n  .card{padding:18px 24px}\n  .pill{display:inline-block;padding:4px 12px;border-radius:999px;background:#ffb020;color:#231303;font-weight:800;font-size:12px}\n</style>\n<div class="card">\n  <span class="pill">CUSTOM LIQUID</span>\n  <h3 style="margin:8px 0 4px">Welcome to {{ store.name }}</h3>\n  <p style="margin:0;font-size:13px;opacity:.9">Bag items: {{ cart.count }} · Top pick: {{ product.title }} ({{ product.price }})</p>\n</div>`
      })
    },
    {
      type: "whatsapp-cta",
      cat: "conversion",
      icon: "💬",
      name: "WhatsApp CTA",
      short: "Big chat button that opens your WhatsApp",
      desc: "A prominent WhatsApp call-to-action — shoppers tap and land in a chat with your store number, ready to order.",
      defaults: () => ({
        heading: "Order on WhatsApp",
        subtext: "Tap below and tell us what you need — we usually reply within minutes.",
        phone: "919876543210",
        buttonLabel: "Chat on WhatsApp"
      })
    },
    {
      type: "button-cta",
      cat: "conversion",
      icon: "🔘",
      name: "Button CTA band",
      short: "Standalone heading + button call-to-action",
      desc: "A focused band with a heading, one line of copy, and a single button that links anywhere on your store.",
      defaults: () => ({
        heading: "Ready to Shop?",
        subtext: "Browse the full catalog — UPI, COD and pickup available.",
        buttonLabel: "Browse Products",
        href: "#products",
        align: "center"
      })
    },
    {
      type: "social-links",
      cat: "conversion",
      icon: "🔗",
      name: "Social links",
      short: "Instagram / Facebook / YouTube follow row",
      desc: "A follow-us row linking your Instagram, Facebook, YouTube and website so shoppers connect everywhere.",
      defaults: () => ({
        title: "Follow Us",
        items: [
          { label: "Instagram", href: "https://instagram.com/", icon: "📸" },
          { label: "Facebook", href: "https://facebook.com/", icon: "👍" },
          { label: "YouTube", href: "https://youtube.com/", icon: "▶️" }
        ]
      })
    }
  ];

  const STORE_PAGES = {
    about: {
      title: "About Our Store",
      body: "We started as a neighbourhood favourite built on honest pricing and personal service. Today our Freeternity storefront brings our complete catalog online with live stock, UPI checkout, and SMS delivery updates."
    },
    shipping: {
      title: "Shipping & Delivery",
      body: "Orders placed before 5 PM dispatch the next morning. Local pickup is available at zero delivery charge, and pan-India courier orders include live tracking links right inside your order status page."
    },
    returns: {
      title: "Returns & Refunds",
      body: "Eligible unused items may be exchanged or refunded within 7 days of delivery. Online Razorpay refunds process directly back to the original payment source."
    },
    hours: {
      title: "Store Hours & Pickup",
      body: "Open Monday–Sunday, 10:00 AM to 9:00 PM IST. Choose Pickup at checkout to skip delivery fees and collect directly from our counter."
    }
  };

  const BUSINESS_DATA = {
    boutique: {
      name: "Meena Boutique",
      slug: "meena-boutique",
      color: "#c2410c",
      menu: [
        { label: "Sarees", children: ["Banarasi Silk", "Organza Festive", "Daily Cotton", "Bridal Edit"] },
        { label: "Kurtis", children: ["Kurti Sets", "Anarkalis", "Co-ord Sets"] },
        { label: "Offers", children: ["Festive Bundles", "Under ₹999"] }
      ],
      products: [
        { name: "Banarasi Silk Saree", price: 2499, emoji: "साड़ी", grad: "linear-gradient(135deg,#be185d,#c2410c)", variants: ["Maroon · Free Size", "Royal Gold · Free Size", "Emerald · Free Size"], gallery: ["Front Drape", "Zari Border", "Blouse Piece"] },
        { name: "Cotton Kurti Set", price: 799, emoji: "कुर्ती", grad: "linear-gradient(135deg,#5b21b6,#be185d)", variants: ["M", "L", "XL"], gallery: ["Full Set", "Sleeve Detail", "Dupatta"] },
        { name: "Festive Lehenga", price: 3499, emoji: "लेहंगा", grad: "linear-gradient(135deg,#b45309,#c2410c)", variants: ["Semi-Stitched", "Custom Fit"], gallery: ["Lookbook", "Flare", "Embroidery"] },
        { name: "Zari Stole", price: 599, emoji: "स्टोल", grad: "linear-gradient(135deg,#047857,#0bb4a6)", variants: ["Ivory", "Peach"], gallery: ["Folded", "Texture", "Drape"] }
      ]
    },
    kirana: {
      name: "Verma Kirana",
      slug: "verma-kirana",
      color: "#047857",
      menu: [
        { label: "Staples", children: ["Basmati Rice", "Atta & Flours", "Toor & Moong Dal"] },
        { label: "Kitchen", children: ["Cold-Pressed Oils", "Masalas", "Dry Fruits"] },
        { label: "Monthly Packs", children: ["Family Ration Box", "Combo Savers"] }
      ],
      products: [
        { name: "Basmati Rice 5kg", price: 549, emoji: "चावल", grad: "linear-gradient(135deg,#047857,#0f766e)", variants: ["2 kg", "5 kg", "10 kg"], gallery: ["Bag Front", "Grain Close-up", "Cooking Tips"] },
        { name: "Mustard Oil 1L", price: 185, emoji: "तेल", grad: "linear-gradient(135deg,#b45309,#ca8a04)", variants: ["500 ml", "1 Litre", "5 Litre Jar"], gallery: ["Bottle", "Seal", "Nutrition"] },
        { name: "Toor Dal 1kg", price: 160, emoji: "दाल", grad: "linear-gradient(135deg,#c2410c,#d97706)", variants: ["500 g", "1 kg"], gallery: ["Pack", "Raw Dal", "Origin"] },
        { name: "Chakki Atta 10kg", price: 420, emoji: "आटा", grad: "linear-gradient(135deg,#0b1b33,#334155)", variants: ["5 kg", "10 kg"], gallery: ["Sack", "Texture", "Expiry"] }
      ]
    },
    kitchen: {
      name: "Spice Route Kitchen",
      slug: "spice-route",
      color: "#9a3412",
      menu: [
        { label: "Main Menu", children: ["Biryanis", "Curries", "Tandoor", "Dosas"] },
        { label: "Combos", children: ["Thali Boxes", "Family Meals", "Office Trays"] },
        { label: "Desserts", children: ["Gulab Jamun", "Phirni"] }
      ],
      products: [
        { name: "Hyderabadi Veg Biryani", price: 199, emoji: "बिरयानी", grad: "linear-gradient(135deg,#c2410c,#b45309)", variants: ["Regular", "Family Pack", "Extra Raita"], gallery: ["Plated", "Handi", "Sides"] },
        { name: "Paneer Butter Masala", price: 249, emoji: "पनीर", grad: "linear-gradient(135deg,#be185d,#9a3412)", variants: ["Half Bowl", "Full Bowl"], gallery: ["Dish", "Garnish", "Naan Combo"] },
        { name: "Masala Dosa", price: 129, emoji: "डोसा", grad: "linear-gradient(135deg,#ca8a04,#c2410c)", variants: ["Classic", "Ghee Roast"], gallery: ["Crisp Fold", "Chutneys", "Sambar"] },
        { name: "Gulab Jamun (4 pc)", price: 99, emoji: "मिठाई", grad: "linear-gradient(135deg,#5b21b6,#be185d)", variants: ["4 pcs", "8 pcs Box"], gallery: ["Warm Bowl", "Box Pack", "Ingredients"] }
      ]
    },
    handloom: {
      name: "Kashi Handloom",
      slug: "kashi-handloom",
      color: "#5b21b6",
      menu: [
        { label: "Weaves", children: ["GI-Tagged Silk", "Linen Sarees", "Stoles"] },
        { label: "Home Decor", children: ["Brass Diyas", "Kulhad Sets", "Cushions"] },
        { label: "Gifting", children: ["Festive Hampers", "Corporate Bulk"] }
      ],
      products: [
        { name: "Handwoven Silk Stole", price: 899, emoji: "स्टोल", grad: "linear-gradient(135deg,#5b21b6,#be185d)", variants: ["Indigo", "Saffron", "Ivory"], gallery: ["Weave", "Tassels", "Gift Box"] },
        { name: "Katan Silk Saree", price: 2999, emoji: "साड़ी", grad: "linear-gradient(135deg,#be185d,#0b1b33)", variants: ["Wine", "Peacock"], gallery: ["Pallu", "Border", "Loom Story"] },
        { name: "Ceramic Kulhad Set", price: 349, emoji: "कुल्हड़", grad: "linear-gradient(135deg,#047857,#0f766e)", variants: ["Set of 4", "Set of 6"], gallery: ["Cup Detail", "Tray", "Box"] },
        { name: "Brass Diya Pair", price: 299, emoji: "दीया", grad: "linear-gradient(135deg,#b45309,#c2410c)", variants: ["Pair", "Set of 4"], gallery: ["Lit View", "Engraving", "Care Card"] }
      ]
    }
  };

  const DEFAULT_SECTION_LIST = [
    "image-banner",
    "collection-list",
    "featured-collection",
    "featured-product",
    "multicolumn",
    "collage",
    "faq",
    "email-signup"
  ];

  const SWATCHES = ["#c2410c", "#047857", "#5b21b6", "#0b1b33", "#be185d", "#0f766e"];

  global.FT_BUILDER_DATA = {
    CATEGORIES,
    WIDGETS,
    STORE_PAGES,
    BUSINESS_DATA,
    DEFAULT_SECTION_LIST,
    SWATCHES
  };
})(window);
