'use client';
import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { api } from '../../lib/api';
import { BUSINESS, mainBranch } from '@/lib/business';
import { useBranches } from '@/components/branches/useBranches';
import { buildMapUrl, formatHoursLine } from '../../lib/maps';
import { customerErrorMessage } from '@/lib/errors';
import { useTypedEarly } from '@/lib/use-typed-early';

// The client gave no coordinates for this address (2026-08-20): buildMapUrl()
// looks the text up, which is more accurate than a guessed point.
const MAIN_BRANCH = { address: BUSINESS.address };

/** The longest message the API takes. */
const MESSAGE_LIMIT = 5000;

// SVG Icons for Contact Details
const LocationIcon = () => (
  <svg className="h-5 w-5 text-red-500" fill="currentColor" viewBox="0 0 20 20">
    <path
      fillRule="evenodd"
      d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z"
      clipRule="evenodd"
    />
  </svg>
);

const PhoneIcon = () => (
  <svg
    className="h-5 w-5 text-gray-500 xl:h-[24px] xl:w-[24px]"
    fill="none"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M19.95 21C17.8667 21 15.8083 20.5458 13.775 19.6375C11.7417 18.7292 9.89167 17.525 8.225 16.025C6.55833 14.525 5.225 12.8333 4.225 10.95C3.225 9.06667 2.725 7.125 2.725 5.125C2.725 4.80833 2.8375 4.5375 3.0625 4.3125C3.2875 4.0875 3.56667 3.975 3.9 3.975H7.9C8.16667 3.975 8.4 4.0625 8.6 4.2375C8.8 4.4125 8.93333 4.63333 9 4.9L9.75 8.4C9.8 8.65 9.77917 8.875 9.6875 9.075C9.59583 9.275 9.43333 9.43333 9.2 9.55L6.675 12.075C7.30833 13.275 8.08333 14.3833 9 15.4C9.91667 16.4167 10.95 17.2833 12.1 18L14.525 15.575C14.7083 15.3917 14.9292 15.2625 15.1875 15.1875C15.4458 15.1125 15.6833 15.1167 15.9 15.2L19.35 15.975C19.65 16.0417 19.8792 16.1875 20.0375 16.4125C20.1958 16.6375 20.275 16.8833 20.275 17.15V20.05C20.275 20.3167 20.175 20.5458 19.975 20.7375C19.775 20.9292 19.5333 21.0167 19.25 21C19.4833 21 19.7167 21 19.95 21Z"
      fill="currentColor"
    />
  </svg>
);

const EmailIcon = () => (
  <svg
    className="h-5 w-5 text-gray-400 xl:h-[24px] xl:w-[24px]"
    fill="none"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M4 20C3.45 20 2.97917 19.8042 2.5875 19.4125C2.19583 19.0208 2 18.55 2 18V6C2 5.45 2.19583 4.97917 2.5875 4.5875C2.97917 4.19583 3.45 4 4 4H20C20.55 4 21.0208 4.19583 21.4125 4.5875C21.8042 4.97917 22 5.45 22 6V18C22 18.55 21.8042 19.0208 21.4125 19.4125C21.0208 19.8042 20.55 20 20 20H4ZM12 13L4 8V18H20V8L12 13ZM12 11L20 6H4L12 11ZM4 8V6V18V8Z"
      fill="currentColor"
    />
  </svg>
);

const ClockIcon = () => (
  <svg
    className="h-5 w-5 text-gray-400 xl:h-[24px] xl:w-[24px]"
    fill="none"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M11.95 22C10.5667 22 9.26667 21.7375 8.05 21.2125C6.83333 20.6875 5.775 19.975 4.875 19.075C3.975 18.175 3.2625 17.1167 2.7375 15.9C2.2125 14.6833 1.95 13.3833 1.95 12C1.95 10.6167 2.2125 9.31667 2.7375 8.1C3.2625 6.88333 3.975 5.825 4.875 4.925C5.775 4.025 6.83333 3.3125 8.05 2.7875C9.26667 2.2625 10.5667 2 11.95 2C13.3333 2 14.6333 2.2625 15.85 2.7875C17.0667 3.3125 18.125 4.025 19.025 4.925C19.925 5.825 20.6375 6.88333 21.1625 8.1C21.6875 9.31667 21.95 10.6167 21.95 12C21.95 13.3833 21.6875 14.6833 21.1625 15.9C20.6375 17.1167 19.925 18.175 19.025 19.075C18.125 19.975 17.0667 20.6875 15.85 21.2125C14.6333 21.7375 13.3333 22 11.95 22ZM11.95 20C14.1833 20 16.075 19.225 17.625 17.675C19.175 16.125 19.95 14.2333 19.95 12C19.95 9.76667 19.175 7.875 17.625 6.325C16.075 4.775 14.1833 4 11.95 4C9.71667 4 7.825 4.775 6.275 6.325C4.725 7.875 3.95 9.76667 3.95 12C3.95 14.2333 4.725 16.125 6.275 17.675C7.825 19.225 9.71667 20 11.95 20ZM10.95 13H15.95V11H12.95V7H10.95V13Z"
      fill="currentColor"
    />
  </svg>
);

const Contact = () => {
  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState('');
  const { branches } = useBranches();
  const hours = formatHoursLine(mainBranch(branches)?.hours);

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }
  const ready = useTypedEarly({
    'contact-name': (value) => updateField('name', value),
    'contact-email': (value) => updateField('email', value),
    'contact-phone': (value) => updateField('phone', value),
    'contact-subject': (value) => updateField('subject', value),
    'contact-message': (value) => updateField('message', value),
  });

  /** The form is laid out to a fixed height, so the count shares the label's line. */
  const nearLimit = form.message.length > MESSAGE_LIMIT - 500;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name || !form.email || !form.message) {
      setFormError('Please fill in all required fields.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await api.contact.submit(form);
      setSubmitted(true);
      setForm({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) {
      setFormError(customerErrorMessage(err, 'Your message was not sent. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-white">
      {/* Hero Banner Section */}
      <section className="relative flex w-full flex-col items-end justify-center overflow-hidden bg-[#E53935] px-6 py-12 sm:px-10 sm:py-16 xl:h-[354px] xl:px-0 xl:py-0 xl:pr-[100px]">
        {/* Background Image */}
        <Image
          src="/images/contact-background.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="z-0 object-cover object-center"
        />
        {/* Below xl the heading sits on the busy part of the photo; a scrim
            keeps the white text readable there. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[1] bg-gradient-to-l from-black/65 via-black/45 to-black/25 xl:hidden"
        />

        {/* Content Box */}
        <div className="relative z-10 flex w-full min-w-0 flex-col items-end gap-3 xl:h-[152px] xl:w-[511px] xl:gap-[14px]">
          <h1
            className="flex items-center justify-end text-right text-[#FFFFFF] xl:h-[84px] xl:w-[357px]"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 700,
              fontSize: 'clamp(32px, 8vw, 56px)',
              lineHeight: 1.3,
            }}
          >
            Get in Touch
          </h1>
          <p
            className="flex items-center justify-end text-right text-[#FFFFFFCC] xl:h-[54px] xl:w-[511px]"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontWeight: 400,
              fontSize: 'clamp(14px, 3.2vw, 18px)',
              lineHeight: 1.5,
            }}
          >
            Have questions or need assistance? Our dedicated team is here to help you find the
            perfect vision solution.
          </p>
        </div>
      </section>

      {/* Main Content Area */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-col px-4 pb-16 pt-10 sm:px-6 xl:px-10 xl:pb-[80px] xl:pt-[80px] min-[1440px]:px-[100px]">
        <div className="flex flex-col gap-12 xl:w-full xl:max-w-[1240px] xl:flex-row xl:gap-10 min-[1440px]:gap-[80px]">
          {/* Left Column: Contact Form */}
          <div
            className="flex shrink-0 flex-col gap-6 rounded-[24px] bg-white p-5 sm:p-8 xl:h-[639.6px] xl:w-[533.6px] xl:gap-[32px] xl:rounded-[32px] xl:p-[48px]"
            style={{
              border: '0.8px solid #F3F4F6',
              boxShadow: '0px 25px 50px -12px rgba(0,0,0,0.25)',
            }}
          >
            <h2
              className="text-[#000000] xl:h-[48px] xl:w-[436px]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 700,
                fontSize: '32px',
                lineHeight: '48px',
              }}
            >
              Send us a message
            </h2>

            {submitted ? (
              <div className="space-y-4 py-8 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
                  <svg
                    className="h-8 w-8 text-green-600"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h3 className="text-[20px] font-bold text-[#1a1a1a]">Message Sent!</h3>
                <p className="text-[14px] text-gray-500">
                  Thank you for reaching out. Our team will get back to you within 24 hours.
                </p>
                <button
                  onClick={() => setSubmitted(false)}
                  className="text-brand-blue mt-2 text-[13px] font-semibold hover:underline"
                >
                  Send another message
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="flex flex-col gap-5 xl:h-[462.8px] xl:w-[436px] xl:gap-[24px]"
              >
                {formError && (
                  <div
                    role="alert"
                    className="rounded-[12px] border border-red-100 bg-red-50 px-4 py-3 text-[13px] text-red-600"
                  >
                    {formError}
                  </div>
                )}

                {/* Row 1: Name & Email */}
                <div className="flex flex-col gap-6 xl:h-[78.6px] xl:w-[436px] xl:flex-row xl:gap-[24px]">
                  {/* Full Name */}
                  <div className="flex flex-col gap-2 xl:h-[78.6px] xl:w-[206px] xl:gap-[8px]">
                    <label
                      htmlFor="contact-name"
                      className="text-[#000000] xl:h-[21px]"
                      style={{
                        fontFamily: 'var(--font-poppins), sans-serif',
                        fontWeight: 600,
                        fontSize: '14px',
                        lineHeight: '21px',
                      }}
                    >
                      Full Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={form.name}
                      maxLength={200}
                      onChange={(e) => updateField('name', e.target.value)}
                      placeholder="Enter your name"
                      required
                      className="focus:border-brand-blue h-[48px] w-full bg-white px-4 py-3 outline-none transition-colors placeholder:text-[#0A0A0A80] xl:h-[49.6px] xl:px-[16px] xl:py-[12px]"
                      style={{
                        borderRadius: '14px',
                        border: '1px solid #C7C5D4',
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '16px',
                      }}
                    />
                  </div>
                  {/* Email */}
                  <div className="flex flex-col gap-2 xl:h-[78.6px] xl:w-[206px] xl:gap-[8px]">
                    <label
                      htmlFor="contact-email"
                      className="text-[#000000] xl:h-[21px]"
                      style={{
                        fontFamily: 'var(--font-poppins), sans-serif',
                        fontWeight: 600,
                        fontSize: '14px',
                        lineHeight: '21px',
                      }}
                    >
                      Email Address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      placeholder="Enter your email"
                      required
                      className="focus:border-brand-blue h-[48px] w-full bg-white px-4 py-3 outline-none transition-colors placeholder:text-[#0A0A0A80] xl:h-[49.6px] xl:px-[16px] xl:py-[12px]"
                      style={{
                        borderRadius: '14px',
                        border: '1px solid #C7C5D4',
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '16px',
                      }}
                    />
                  </div>
                </div>

                {/* Row 2: Phone & Subject */}
                <div className="flex flex-col gap-6 xl:h-[78.6px] xl:w-[436px] xl:flex-row xl:gap-[24px]">
                  {/* Phone */}
                  <div className="flex flex-col gap-2 xl:h-[78.6px] xl:w-[206px] xl:gap-[8px]">
                    <label
                      htmlFor="contact-phone"
                      className="text-[#000000] xl:h-[21px]"
                      style={{
                        fontFamily: 'var(--font-poppins), sans-serif',
                        fontWeight: 600,
                        fontSize: '14px',
                        lineHeight: '21px',
                      }}
                    >
                      Phone Number
                    </label>
                    <input
                      id="contact-phone"
                      type="tel"
                      value={form.phone}
                      maxLength={50}
                      onChange={(e) => updateField('phone', e.target.value)}
                      placeholder="Enter your phone"
                      className="focus:border-brand-blue h-[48px] w-full bg-white px-4 py-3 outline-none transition-colors placeholder:text-[#0A0A0A80] xl:h-[49.6px] xl:px-[16px] xl:py-[12px]"
                      style={{
                        borderRadius: '14px',
                        border: '1px solid #C7C5D4',
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '16px',
                      }}
                    />
                  </div>
                  {/* Subject */}
                  <div className="flex flex-col gap-2 xl:h-[78.6px] xl:w-[206px] xl:gap-[8px]">
                    <label
                      htmlFor="contact-subject"
                      className="text-[#000000] xl:h-[21px]"
                      style={{
                        fontFamily: 'var(--font-poppins), sans-serif',
                        fontWeight: 600,
                        fontSize: '14px',
                        lineHeight: '21px',
                      }}
                    >
                      Subject
                    </label>
                    <input
                      id="contact-subject"
                      type="text"
                      value={form.subject}
                      maxLength={200}
                      onChange={(e) => updateField('subject', e.target.value)}
                      placeholder="Enter subject"
                      className="focus:border-brand-blue h-[48px] w-full bg-white px-4 py-3 outline-none transition-colors placeholder:text-[#0A0A0A80] xl:h-[49.6px] xl:px-[16px] xl:py-[12px]"
                      style={{
                        borderRadius: '14px',
                        border: '1px solid #C7C5D4',
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '16px',
                      }}
                    />
                  </div>
                </div>

                {/* Message */}
                <div className="flex flex-col gap-2 xl:h-[174.6px] xl:w-[436px] xl:gap-[8px]">
                  <label
                    htmlFor="contact-message"
                    className="text-[#000000] xl:h-[21px]"
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 600,
                      fontSize: '14px',
                      lineHeight: '21px',
                    }}
                  >
                    Message
                    {nearLimit && (
                      <span className="text-ink-muted float-right text-[13px] font-normal">
                        {form.message.length.toLocaleString('en-KE')} of{' '}
                        {MESSAGE_LIMIT.toLocaleString('en-KE')} characters
                      </span>
                    )}
                  </label>
                  <textarea
                    id="contact-message"
                    value={form.message}
                    onChange={(e) => updateField('message', e.target.value)}
                    placeholder="Your message here..."
                    required
                    maxLength={MESSAGE_LIMIT}
                    className="focus:border-brand-blue min-h-[140px] w-full resize-none bg-white px-4 py-3 outline-none transition-colors placeholder:text-[#0A0A0A80] xl:h-[145.6px] xl:px-[16px] xl:py-[12px]"
                    style={{
                      borderRadius: '14px',
                      border: '1px solid #C7C5D4',
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '16px',
                    }}
                  />
                </div>

                {/* Button */}
                <button
                  type="submit"
                  disabled={submitting || !ready}
                  className="bg-brand-blue flex h-[52px] w-full shrink-0 items-center justify-center text-white transition-opacity hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 xl:h-[59px] xl:w-[436px] xl:py-[16px]"
                  style={{ borderRadius: '14px' }}
                >
                  <span
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 700,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    {submitting ? 'Sending...' : 'Send Message'}
                  </span>
                </button>
              </form>
            )}
          </div>

          {/* Right Column: Location & Contact */}
          <div className="flex shrink-0 flex-col xl:w-[533.6px] xl:pt-[40px]">
            <h2
              className="text-[#000000] xl:h-[48px] xl:w-[533.6px]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 700,
                fontSize: '32px',
                lineHeight: '48px',
              }}
            >
              Location & Contact
            </h2>
            <p
              className="mt-2 text-[#717182] xl:mt-[16px] xl:h-[58.5px] xl:w-[533.6px]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: '18px',
                lineHeight: '29.25px',
              }}
            >
              Visit our showroom in Nairobi or contact us through any of our channels. We're always
              available to help.
            </p>

            <div className="mt-6 flex flex-col gap-4 xl:mt-[32px] xl:h-[450.4px] xl:w-[533.6px] xl:gap-[24px]">
              {/* Card 1: Studio */}
              <div
                className="flex items-center gap-4 bg-[#F9FAFB] p-4 xl:h-[94.6px] xl:w-[533.6px] xl:gap-[16px] xl:p-[24px]"
                style={{ borderRadius: '16px', border: '0.8px solid #E5E7EB' }}
              >
                <div className="flex items-center justify-center text-[24px] xl:h-[45px] xl:w-[33px]">
                  📍
                </div>
                <div className="flex flex-col xl:h-[45px]">
                  <h4
                    className="text-[#000000] xl:h-[24px]"
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 600,
                      fontSize: '16px',
                      lineHeight: '24px',
                    }}
                  >
                    Our Studio
                  </h4>
                  <p
                    className="text-[#717182] xl:h-[21px]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '14px',
                      lineHeight: '21px',
                    }}
                  >
                    {MAIN_BRANCH.address}
                  </p>
                </div>
              </div>

              {/* Card 2: Phone */}
              <div
                className="flex items-center gap-4 bg-[#F9FAFB] p-4 xl:h-[94.6px] xl:w-[533.6px] xl:gap-[16px] xl:p-[24px]"
                style={{ borderRadius: '16px', border: '0.8px solid #E5E7EB' }}
              >
                <div className="flex items-center justify-center xl:h-[45px] xl:w-[33px]">
                  <PhoneIcon />
                </div>
                <div className="flex flex-col xl:h-[45px]">
                  <h4
                    className="text-[#000000] xl:h-[24px]"
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 600,
                      fontSize: '16px',
                      lineHeight: '24px',
                    }}
                  >
                    Phone Support
                  </h4>
                  <p
                    className="text-[#717182] xl:h-[21px]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '14px',
                      lineHeight: '21px',
                    }}
                  >
                    <a href={BUSINESS.phoneHref} className="hover:underline">
                      {BUSINESS.phone}
                    </a>{' '}
                    /{' '}
                    <a href={BUSINESS.phoneSecondaryHref} className="hover:underline">
                      {BUSINESS.phoneSecondary}
                    </a>
                  </p>
                </div>
              </div>

              {/* Card 3: Email */}
              <div
                className="flex items-center gap-4 bg-[#F9FAFB] p-4 xl:h-[94.6px] xl:w-[533.6px] xl:gap-[16px] xl:p-[24px]"
                style={{ borderRadius: '16px', border: '0.8px solid #E5E7EB' }}
              >
                <div className="flex items-center justify-center xl:h-[45px] xl:w-[33px]">
                  <EmailIcon />
                </div>
                <div className="flex flex-col xl:h-[45px]">
                  <h4
                    className="text-[#000000] xl:h-[24px]"
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 600,
                      fontSize: '16px',
                      lineHeight: '24px',
                    }}
                  >
                    Email Support
                  </h4>
                  <p
                    className="text-[#717182] xl:h-[21px]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '14px',
                      lineHeight: '21px',
                    }}
                  >
                    <a href={`mailto:${BUSINESS.email}`} className="hover:underline">
                      {BUSINESS.email}
                    </a>
                  </p>
                </div>
              </div>

              {/* Card 4: Hours */}
              <div
                className="flex items-center gap-4 bg-[#F9FAFB] p-4 xl:h-[94.6px] xl:w-[533.6px] xl:gap-[16px] xl:p-[24px]"
                style={{ borderRadius: '16px', border: '0.8px solid #E5E7EB' }}
              >
                <div className="flex items-center justify-center xl:h-[45px] xl:w-[33px]">
                  <ClockIcon />
                </div>
                <div className="flex flex-col xl:h-[45px]">
                  <h4
                    className="text-[#000000] xl:h-[24px]"
                    style={{
                      fontFamily: 'var(--font-poppins), sans-serif',
                      fontWeight: 600,
                      fontSize: '16px',
                      lineHeight: '24px',
                    }}
                  >
                    Opening Hours
                  </h4>
                  <p
                    className="text-[#717182] xl:h-[21px]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '14px',
                      lineHeight: '21px',
                    }}
                  >
                    {hours ? `${hours}. ` : 'Hours differ by branch. '}
                    <Link href="/branch-locator" className="text-brand-blue underline">
                      {hours ? 'Other branches' : 'See every branch'}
                    </Link>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Map Section */}
        <div
          className="relative overflow-hidden bg-white xl:mt-[40.1px] xl:h-[300px] xl:w-full xl:max-w-[1240px]"
          style={{
            borderRadius: '32px',
            border: '0.8px solid #F3F4F6',
            boxShadow: 'none',
          }}
        >
          <iframe
            src={buildMapUrl(MAIN_BRANCH)}
            className="h-full w-full border-none"
            allowFullScreen=""
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            title="Google Map Location"
          ></iframe>
        </div>
      </div>
    </div>
  );
};

export default function Page() {
  return <Contact />;
}
