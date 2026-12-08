import React from 'react';

/**
 * Customer testimonials (SPEC-12 D). Staff publish them in the admin panel
 * (Content → Testimonials); `TestimonialsSection` reads the active ones from
 * `GET /api/testimonials`. With none active this renders nothing — there is
 * deliberately no built-in fallback, so the storefront can never show
 * invented people.
 *
 * @param {{ testimonials?: import('@optex/api-client').Testimonial[] }} props
 */
const Testimonials = ({ testimonials = [] }) => {
  if (testimonials.length === 0) return null;

  return (
    <section
      aria-labelledby="testimonials-heading"
      className="flex w-full flex-col items-center bg-[#F9F9F9] px-6 py-[56px] lg:px-[100px] lg:pb-[80px] lg:pt-[80px]"
    >
      <div className="flex w-full flex-col lg:w-[1240px]" style={{ gap: '60px' }}>
        {/* Header */}
        <div className="flex flex-col items-center lg:w-[1240px]" style={{ gap: '12px' }}>
          <span
            className="text-center uppercase text-[#E53935]"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 600,
              fontSize: '16px',
              lineHeight: '24px',
              letterSpacing: '-0.16px',
            }}
          >
            Testimonials
          </span>
          <h2
            id="testimonials-heading"
            className="text-center text-[#000000]"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 700,
              fontSize: 'clamp(28px, 6vw, 48px)',
              lineHeight: 1.2,
              letterSpacing: '-0.48px',
              margin: 0,
            }}
          >
            What Our Customers Say
          </h2>
        </div>

        {/* Grid: three per row on desktop, however many are published. */}
        <ul
          className="grid w-full grid-cols-1 lg:w-[1240px] lg:grid-cols-3"
          style={{ gap: '24px' }}
        >
          {testimonials.map((item) => {
            const stars = Math.max(1, Math.min(5, Number(item.rating) || 5));
            return (
              <li
                key={item.id}
                className="flex w-full flex-col bg-[#FFFFFF] px-6 pb-6 pt-6 transition-transform duration-500 hover:-translate-y-1 lg:h-[332.97px] lg:px-[33px] lg:pb-[9px] lg:pt-[33px]"
                style={{
                  gap: '20px',
                  borderRadius: '24px',
                  border: '1px solid #E5E7EB',
                  boxShadow: '0px 1px 3px 0px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)',
                }}
              >
                {/* Stars */}
                <div
                  className="flex flex-row items-center lg:h-[30px]"
                  style={{ gap: '4px' }}
                  role="img"
                  aria-label={`Rated ${stars} out of 5`}
                >
                  {Array.from({ length: stars }, (_, i) => (
                    <svg
                      key={i}
                      width="21"
                      height="21"
                      viewBox="0 0 20 20"
                      fill="#FFD700"
                      aria-hidden="true"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                    </svg>
                  ))}
                </div>

                {/* Quote */}
                <blockquote
                  className="min-h-0 flex-1 overflow-y-auto whitespace-pre-line text-[#1A1A1A] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 400,
                    fontSize: '16px',
                    lineHeight: '25.6px',
                    letterSpacing: '-0.16px',
                    margin: 0,
                  }}
                >
                  {item.quote}
                </blockquote>

                {/* Who */}
                <div
                  className="mt-auto flex flex-shrink-0 flex-row items-center pt-[20px] lg:h-[69px]"
                  style={{ gap: '16px', borderTop: '1px solid #D4D4D4' }}
                >
                  {item.photoUrl ? (
                    // A plain img: staff may link a photo on any https host,
                    // which next/image would refuse without a remotePatterns
                    // entry. The fixed 48x48 box means loading it never shifts
                    // the layout.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.photoUrl}
                      alt=""
                      width={48}
                      height={48}
                      loading="lazy"
                      decoding="async"
                      className="h-[48px] w-[48px] flex-shrink-0 object-cover"
                      style={{ borderRadius: '9999px', backgroundColor: '#F5F5F5' }}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="bg-brand-blue flex h-[48px] w-[48px] flex-shrink-0 items-center justify-center text-[16px] font-semibold text-white"
                      style={{ borderRadius: '9999px' }}
                    >
                      {initials(item.name)}
                    </span>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col justify-center">
                    <p
                      className="truncate text-[#000000]"
                      style={{
                        fontFamily: 'var(--font-poppins), sans-serif',
                        fontWeight: 600,
                        fontSize: '16px',
                        lineHeight: '24px',
                        letterSpacing: '-0.16px',
                        margin: 0,
                      }}
                    >
                      {item.name}
                    </p>
                    {item.location ? (
                      <p
                        className="truncate text-[#717182]"
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontWeight: 400,
                          fontSize: '14px',
                          lineHeight: '21px',
                          letterSpacing: '-0.14px',
                          margin: 0,
                        }}
                      >
                        {item.location}
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};

function initials(name) {
  return String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default Testimonials;
