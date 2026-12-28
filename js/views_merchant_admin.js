/* ==========================================================================
   Loam — View: Merchant Admin
   Embeds the Freeternity Merchant Admin (products, orders, X-Ray,
   layout builder, media gallery, theme mixer) via an iframe.
   ========================================================================== */

(function (global) {
  'use strict';

  global.LOAM_VIEWS = global.LOAM_VIEWS || {};

  function renderMerchantAdmin(container) {
    container.innerHTML =
      '<div class="view-stack">' +
        '<section class="surface surface-moss">' +
          '<h1 class="display-h1">Merchant Admin</h1>' +
          '<p class="body-muted measure">Embedded Freeternity Merchant Admin — products, orders, Business X-Ray, Layout Builder, Media Gallery, Theme Mixer.</p>' +
        '</section>' +
        '<iframe src="/admin.html" title="Merchant Admin" style="width:100%;height:800px;border:0;min-height:600px;background:#fff;"></iframe>' +
      '</div>';
  }

  global.LOAM_VIEWS.merchant = renderMerchantAdmin;
})(window);
