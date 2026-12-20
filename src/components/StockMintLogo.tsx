'use client';

import { useId } from 'react';

export interface StockMintLogoProps {
  className?: string;
}

/**
 * Custom isometric 3D StockMint emblem (3D emerald minting press + rising 24K gold coin & breakout arrow).
 * Matches `src/app/icon.svg` browser favicon.
 */
export function StockMintLogo({ className = 'h-10 w-10' }: StockMintLogoProps) {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={`sm-bg-${uid}`}
          x1="6"
          y1="4"
          x2="58"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#063e2e" />
          <stop offset="55%" stopColor="#071c16" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient
          id={`sm-rim-${uid}`}
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="48%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient
          id={`sm-top-${uid}`}
          x1="14"
          y1="30"
          x2="50"
          y2="46"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6ee7b7" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
        <linearGradient
          id={`sm-left-${uid}`}
          x1="14"
          y1="37"
          x2="32"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient
          id={`sm-right-${uid}`}
          x1="32"
          y1="37"
          x2="50"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#059669" />
          <stop offset="100%" stopColor="#064e3b" />
        </linearGradient>
        <linearGradient
          id={`sm-coin-${uid}`}
          x1="20"
          y1="10"
          x2="44"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="45%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
        <radialGradient id={`sm-glow-${uid}`} cx="50%" cy="38%" r="48%">
          <stop offset="0%" stopColor="#34d399" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="15"
        fill={`url(#sm-bg-${uid})`}
        stroke={`url(#sm-rim-${uid})`}
        strokeWidth="2.6"
      />
      <circle cx="32" cy="26" r="24" fill={`url(#sm-glow-${uid})`} />

      {/* 3D Isometric Emerald Mint Press Base */}
      <path d="M32 30L50 38.5L32 47L14 38.5L32 30Z" fill={`url(#sm-top-${uid})`} />
      <path d="M14 38.5L32 47V55.5L14 47V38.5Z" fill={`url(#sm-left-${uid})`} />
      <path d="M50 38.5L32 47V55.5L50 47V38.5Z" fill={`url(#sm-right-${uid})`} />
      <path
        d="M14 38.5L32 47L50 38.5"
        stroke="#a7f3d0"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M32 34.5L41.5 39L32 43.5L22.5 39L32 34.5Z" fill="#031a13" />

      {/* Rising 24K Gold Bullion Coin */}
      <circle cx="32" cy="22.5" r="13" fill="#92400e" />
      <circle
        cx="32"
        cy="21.5"
        r="12.5"
        fill={`url(#sm-coin-${uid})`}
        stroke="#fef08a"
        strokeWidth="1.4"
      />
      <circle
        cx="32"
        cy="21.5"
        r="9.4"
        stroke="#b45309"
        strokeOpacity="0.45"
        strokeWidth="1.1"
      />

      {/* Upward Stock Breakout Trend Arrow */}
      <path
        d="M25.2 24.8L29.8 20.2L33 23.2L38.8 17.2"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M34.2 17.2H38.8V21.8"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* 4-Point Mint Sparkle */}
      <path
        d="M49 10L50.2 13.3L53.5 14.5L50.2 15.7L49 19L47.8 15.7L44.5 14.5L47.8 13.3L49 10Z"
        fill="#fef08a"
      />
    </svg>
  );
}
