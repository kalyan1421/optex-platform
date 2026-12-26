'use client';

import React, { useState } from 'react';
import { kes } from '@/lib/money';

/**
 * Features / Specifications / Shipping tab switcher. The only reason this is
 * a client component at all is the tab state itself — the content of every
 * panel is static, server-fetched `product` data.
 */
export default function ProductTabs({ product, delivery }) {
  const [activeTab, setActiveTab] = useState('Features');
  // Only what the product row says. "Anti-reflective coating" used to be listed
  // on every frame, although it is a lens extra the customer pays for.
  const features = [
    product.frame_material && `${product.frame_material} construction`,
    product.frame_shape && `${product.frame_shape} frame shape`,
  ].filter(Boolean);

  return (
    <div className="mx-auto mb-[60px] w-full max-w-[1240px]">
      {/* P-03: three tabs at a 40px gap do not fit 375px, and the strip had no
          overflow handling — so it pushed the page sideways instead of
          scrolling itself. `hide-scrollbar` matches the similar-products
          carousel, which already scrolls this way. */}
      <div
        className="hide-scrollbar mb-[32px] flex h-[50.8px] gap-[20px] overflow-x-auto border-b-[0.8px] border-[#D4D4D4] sm:gap-[40px]"
        role="tablist"
      >
        {['Features', 'Specifications', 'Shipping'].map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`product-tabpanel-${tab.toLowerCase()}`}
            onClick={() => setActiveTab(tab)}
            className={`flex h-[50px] shrink-0 items-center justify-center whitespace-nowrap pb-[4px] text-[16px] leading-[24px] transition-all sm:text-[20px] sm:leading-[30px] ${activeTab === tab ? 'border-brand-blue text-brand-blue border-b-[4px]' : 'text-[#717182] hover:text-black'}`}
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 700,
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Features' && (
        <div
          id="product-tabpanel-features"
          role="tabpanel"
          className="flex min-h-[185px] flex-col gap-[16px] md:flex-row"
        >
          <div className="flex flex-col gap-[16px] py-[8px] md:w-[469.6px]">
            <ul className="flex flex-col gap-[16px]">
              {features.map((feat, i) => (
                <li key={i} className="flex items-center">
                  <span className="mr-[12px] h-[8px] w-[8px] flex-shrink-0 rounded-[26843500px] bg-[#E53935]"></span>
                  <span
                    className="text-[#4A4A4A]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '16px',
                      lineHeight: '24px',
                      fontWeight: 400,
                    }}
                  >
                    {feat}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="md:ml-[40px] md:w-[469.6px]">
            <div className="flex h-full w-full flex-col gap-[16px] rounded-[32px] bg-[#F9F9F9] p-[32px]">
              <h4
                className="text-[#0A0A0A]"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontSize: '18px',
                  lineHeight: '27px',
                  fontWeight: 700,
                }}
              >
                Premium Packaging Included
              </h4>
              <p
                className="text-[#717182]"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontSize: '16px',
                  lineHeight: '26px',
                  fontWeight: 400,
                }}
              >
                Every pair of glasses comes with our signature hard case, a microfiber cleaning
                cloth, and a certificate of authenticity.
              </p>
            </div>
          </div>
        </div>
      )}
      {activeTab === 'Specifications' && (
        <div
          id="product-tabpanel-specifications"
          role="tabpanel"
          className="text-[#4A4A4A]"
          style={{
            fontFamily: 'var(--font-montserrat), sans-serif',
            fontSize: '16px',
            lineHeight: '24px',
            fontWeight: 400,
          }}
        >
          <dl className="grid max-w-md grid-cols-2 gap-4">
            {[
              ['SKU', product.sku],
              ['Brand', product.brand],
              ['Material', product.frame_material],
              ['Shape', product.frame_shape],
              ['Gender', product.gender],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="font-bold text-gray-900">{k}</dt>
                  <dd className="capitalize">{v}</dd>
                </React.Fragment>
              ))}
          </dl>
        </div>
      )}
      {activeTab === 'Shipping' && (
        <div
          id="product-tabpanel-shipping"
          role="tabpanel"
          className="text-[#4A4A4A]"
          style={{
            fontFamily: 'var(--font-montserrat), sans-serif',
            fontSize: '16px',
            lineHeight: '24px',
            fontWeight: 400,
          }}
        >
          <p>
            Delivery within Nairobi: 1-2 business days. Other counties: 3-5 business days.{' '}
            {delivery.flatFeeKes > 0
              ? `Delivery costs ${kes(delivery.flatFeeKes)} per order`
              : 'Delivery is free'}
            {delivery.flatFeeKes > 0 && delivery.freeOverKes
              ? `, and is free when you spend ${kes(delivery.freeOverKes)} or more`
              : ''}
            .{delivery.pickupInStore ? ' Collecting from a branch is free.' : ''} Checkout shows the
            exact fee for your address.
          </p>
        </div>
      )}
    </div>
  );
}
