import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};

export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(145deg, #063e2e 0%, #071c16 55%, #09090b 100%)',
          borderRadius: 40,
          border: '6px solid #10b981',
        }}
      >
        <svg
          width="148"
          height="148"
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M32 30L50 38.5L32 47L14 38.5L32 30Z" fill="#34d399" />
          <path d="M14 38.5L32 47V55.5L14 47V38.5Z" fill="#10b981" />
          <path d="M50 38.5L32 47V55.5L50 47V38.5Z" fill="#047857" />
          <path d="M32 34.5L41.5 39L32 43.5L22.5 39L32 34.5Z" fill="#031a13" />
          <circle cx="32" cy="22.5" r="13" fill="#92400e" />
          <circle cx="32" cy="21.5" r="12.5" fill="#fbbf24" stroke="#fef08a" strokeWidth="1.5" />
          <path
            d="M25.2 24.8L29.8 20.2L33 23.2L38.8 17.2"
            stroke="#ffffff"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M34.2 17.2H38.8V21.8"
            stroke="#ffffff"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M49 10L50.2 13.3L53.5 14.5L50.2 15.7L49 19L47.8 15.7L44.5 14.5L47.8 13.3L49 10Z"
            fill="#fef08a"
          />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
