export function HeroLogisticsSvg() {
  return (
    <div className="rounded-lg border border-light-border bg-light-surface-subtle p-wb-md shadow-card lg:p-wb-lg">
      <svg
        viewBox="0 0 600 420"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-auto w-full"
        role="img"
        aria-label="Diagram showing winter blankets moving from donors through collection centres and approved volunteers to shelter verification"
      >
        <rect x="0" y="0" width="600" height="420" rx="12" fill="#F8FAFC" />
        <circle cx="520" cy="70" r="90" fill="#E8F2FF" />
        <circle cx="90" cy="340" r="70" fill="#FFEEDA" />

        <path
          d="M125 145 C 195 75, 255 75, 300 145"
          stroke="#0496FF"
          strokeWidth="3"
          strokeDasharray="7 6"
          strokeLinecap="round"
        />
        <path
          d="M300 195 C 335 255, 375 275, 435 275"
          stroke="#0496FF"
          strokeWidth="3"
          strokeDasharray="7 6"
          strokeLinecap="round"
        />
        <path
          d="M135 295 C 215 335, 325 335, 435 295"
          stroke="#006BA6"
          strokeWidth="2.5"
          strokeOpacity="0.25"
          strokeLinecap="round"
        />

        <circle cx="212" cy="92" r="5" fill="#0496FF" />
        <circle cx="362" cy="252" r="5" fill="#FFBC42" />

        {/* Node 1: Donors */}
        <g transform="translate(36, 76)">
          <rect
            width="172"
            height="114"
            rx="14"
            fill="#FFFFFF"
            stroke="#E2E8F0"
            strokeWidth="1.5"
          />
          <rect x="16" y="16" width="40" height="40" rx="10" fill="#FFEEDA" />
          <rect x="24" y="26" width="24" height="6" rx="3" fill="#FFBC42" />
          <rect x="24" y="34" width="24" height="6" rx="3" fill="#006BA6" />
          <rect x="24" y="42" width="24" height="6" rx="3" fill="#0496FF" />
          <text
            x="68"
            y="34"
            fill="#0F172A"
            fontFamily="var(--font-heading)"
            fontSize="14"
            fontWeight="700"
          >
            Donors
          </text>
          <text
            x="68"
            y="52"
            fill="#475569"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="500"
          >
            Blanket Pledges
          </text>
          <rect x="16" y="72" width="140" height="24" rx="6" fill="#F8FAFC" />
          <circle cx="28" cy="84" r="4" fill="#FFBC42" />
          <text
            x="38"
            y="88"
            fill="#475569"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="600"
          >
            Logged &amp; Tagged
          </text>
        </g>

        {/* Node 2: Collection Hub */}
        <g transform="translate(216, 134)">
          <rect
            width="182"
            height="122"
            rx="14"
            fill="#FFFFFF"
            stroke="#006BA6"
            strokeWidth="1.75"
          />
          <rect x="16" y="16" width="42" height="42" rx="10" fill="#E8F2FF" />
          <path
            d="M37 25L47 29V36C47 42.5 42.7 48.2 37 50C31.3 48.2 27 42.5 27 36V29L37 25Z"
            stroke="#006BA6"
            strokeWidth="2"
            fill="#FFFFFF"
          />
          <path
            d="M33 37L36 40L42 34"
            stroke="#0496FF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="70"
            y="34"
            fill="#0F172A"
            fontFamily="var(--font-heading)"
            fontSize="14"
            fontWeight="700"
          >
            Collection Hub
          </text>
          <text
            x="70"
            y="52"
            fill="#475569"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="500"
          >
            Physical Inspection
          </text>
          <rect x="16" y="74" width="150" height="30" rx="8" fill="#E8F2FF" />
          <text
            x="28"
            y="93"
            fill="#003353"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="600"
          >
            Accepted &amp; Allocated
          </text>
        </g>

        {/* Node 3: Volunteers */}
        <g transform="translate(46, 248)">
          <rect
            width="176"
            height="114"
            rx="14"
            fill="#FFFFFF"
            stroke="#E2E8F0"
            strokeWidth="1.5"
          />
          <rect x="16" y="16" width="40" height="40" rx="10" fill="#EAF1FF" />
          <circle cx="30" cy="44" r="4" stroke="#006BA6" strokeWidth="2" />
          <circle cx="44" cy="28" r="4" fill="#FFBC42" />
          <path
            d="M30 40V34C30 30.7 32.7 28 36 28H40"
            stroke="#0496FF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <text
            x="68"
            y="34"
            fill="#0F172A"
            fontFamily="var(--font-heading)"
            fontSize="14"
            fontWeight="700"
          >
            Volunteers
          </text>
          <text
            x="68"
            y="52"
            fill="#475569"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="500"
          >
            Approved Pickups
          </text>
          <rect x="16" y="72" width="144" height="24" rx="6" fill="#FFEEDA" />
          <text
            x="28"
            y="88"
            fill="#432C00"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="600"
          >
            In Transit to Shelter
          </text>
        </g>

        {/* Node 4: Shelter Delivery */}
        <g transform="translate(382, 224)">
          <rect
            width="184"
            height="132"
            rx="14"
            fill="#FFFFFF"
            stroke="#8F2D56"
            strokeWidth="1.75"
          />
          <rect x="16" y="16" width="42" height="42" rx="10" fill="#FFECF0" />
          <path
            d="M25 36L37 26L49 36"
            stroke="#8F2D56"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M29 35V46H45V35"
            stroke="#8F2D56"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="70"
            y="34"
            fill="#0F172A"
            fontFamily="var(--font-heading)"
            fontSize="14"
            fontWeight="700"
          >
            Shelter Delivery
          </text>
          <text
            x="70"
            y="52"
            fill="#475569"
            fontFamily="var(--font-sans)"
            fontSize="11"
            fontWeight="500"
          >
            Verified by NGO
          </text>
          <rect x="16" y="72" width="152" height="42" rx="8" fill="#8F2D56" />
          <text
            x="28"
            y="90"
            fill="#FFFFFF"
            fontFamily="var(--font-sans)"
            fontSize="10"
            fontWeight="600"
          >
            ONE-TIME CODE
          </text>
          <text
            x="28"
            y="105"
            fill="#FFBC42"
            fontFamily="var(--font-heading)"
            fontSize="13"
            fontWeight="700"
          >
            6-DIGIT VERIFIED
          </text>
        </g>
      </svg>
    </div>
  );
}
