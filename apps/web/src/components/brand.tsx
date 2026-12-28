import { AGENCY_NAME } from '@workmesh/contracts';

/** Two crossing threads that read as a W and as a piece of mesh. */
export const Mark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
    <rect width="32" height="32" rx="9" fill="#d12a5c" />
    <path d="M6.5 10.5 12 22l7-12" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="m13 10 7 12 5.5-11.5" stroke="#ffc2d3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Logo = () => <span className="logo"><Mark />WorkMesh</span>;

const COLUMNS = [0, 1, 2, 3, 4, 5, 6];

const Weave = () => (
  <svg viewBox="0 0 560 640" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden>
    {COLUMNS.map((i) => (
      <g key={i} strokeWidth="14" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${i * 80} 0l80 160-80 160 80 160-80 160`} stroke="#8c1a45" />
        <path d={`M${i * 80 + 80} 0l-80 160 80 160-80 160 80 160`} stroke="#5d2350" />
      </g>
    ))}
  </svg>
);

export const GateArt = () => (
  <aside className="gate-art">
    <Weave />
    <span className="logo" style={{ position: 'relative' }}><Mark size={32} />WorkMesh</span>
    <p>Every brief, design and approval on one thread.</p>
    <small>{AGENCY_NAME}</small>
  </aside>
);
