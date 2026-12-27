// Authentic Indian Credit Card Artwork & Theme Auto-Matcher
// Maps Bank + Card Variant + Network to realistic physical card visual skins
// with brushed metal, diagonal splits, and subtle brand motifs (100% local, zero CORS/broken images).

export interface CardArtwork {
  id: string;
  label: string;
  matched: boolean;
  background: string;
  overlayPattern?: string;
  accentColor: string;
  borderColor?: string;
  motifText?: string;
  motifSubtext?: string;
  motifColor?: string;
  accentBarGradient?: string;
  isMetal?: boolean;
}

const BRUSHED_METAL_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ffffff' stop-opacity='0.06'/%3E%3Cstop offset='50%25' stop-color='%23000000' stop-opacity='0'/%3E%3Cstop offset='100%25' stop-color='%23ffffff' stop-opacity='0.04'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='160' height='160' fill='url(%23g)'/%3E%3Cpath d='M0 20H160M0 40H160M0 60H160M0 80H160M0 100H160M0 120H160M0 140H160' stroke='%23ffffff' stroke-opacity='0.025' stroke-width='0.6'/%3E%3C/svg%3E\")";

const SUBTLE_GRID_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40' viewBox='0 0 40 40'%3E%3Cpath d='M0 40L40 0M-10 10L10 -10M30 50L50 30' stroke='%23ffffff' stroke-opacity='0.045' stroke-width='0.8'/%3E%3C/svg%3E\")";

const AIRTEL_WAVE_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='200' viewBox='0 0 320 200'%3E%3Cpath d='M180 -20 C 260 40, 290 120, 210 220 L 340 220 L 340 -20 Z' fill='%23E40000' fill-opacity='0.38'/%3E%3Cpath d='M220 -20 C 285 45, 310 120, 245 220' stroke='%23ffffff' stroke-opacity='0.14' stroke-width='2' fill='none'/%3E%3C/svg%3E\")";

const LUXURY_DIAMOND_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='36' height='36' viewBox='0 0 36 36'%3E%3Cpath d='M18 0L36 18L18 36L0 18Z' fill='none' stroke='%23F59E0B' stroke-opacity='0.08' stroke-width='0.7'/%3E%3C/svg%3E\")";

export function getCardArtwork(card: {
  bank?: string;
  name?: string;
  network?: string;
  gradient?: string;
  accent?: string;
}): CardArtwork {
  const bank = (card.bank || '').toLowerCase();
  const name = (card.name || '').toLowerCase();
  const network = (card.network || '').toLowerCase();
  const combined = `${bank} ${name}`;

  // 1. OneCard (Federal Bank / BOB / SBM / CSB / South Indian / Indian Bank Metal OneCard)
  if (combined.includes('one card') || combined.includes('onecard')) {
    return {
      id: 'onecard-metal',
      label: 'OneCard Metal',
      matched: true,
      background:
        'radial-gradient(circle at 82% 24%, rgba(255, 255, 255, 0.14) 0%, transparent 42%), linear-gradient(145deg, #1F242D 0%, #0E1117 48%, #1A1F28 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#CBD5E1',
      borderColor: 'rgba(203, 213, 225, 0.35)',
      motifText: 'ONE',
      motifSubtext: 'METAL',
      motifColor: 'rgba(226, 232, 240, 0.22)',
      accentBarGradient: 'linear-gradient(90deg, rgba(226,232,240,0.45), rgba(148,163,184,0.12), rgba(226,232,240,0.35))',
      isMetal: true
    };
  }

  // 2. Airtel Axis Bank Credit Card (RuPay / Mastercard)
  if (combined.includes('airtel') && combined.includes('axis')) {
    return {
      id: 'airtel-axis',
      label: 'Airtel Axis Bank',
      matched: true,
      background:
        'radial-gradient(circle at 88% 78%, rgba(228, 0, 0, 0.42) 0%, transparent 52%), linear-gradient(132deg, #121216 0%, #260710 46%, #7F1D1D 76%, #B91C1C 100%)',
      overlayPattern: AIRTEL_WAVE_SVG,
      accentColor: '#EF4444',
      borderColor: 'rgba(239, 68, 68, 0.4)',
      motifText: 'airtel',
      motifSubtext: network.includes('rupay') ? 'RuPay' : 'AXIS',
      motifColor: 'rgba(255, 255, 255, 0.24)',
      accentBarGradient: 'linear-gradient(90deg, #EF4444 0%, #991B1B 50%, #1F2937 100%)'
    };
  }

  // 3. Axis Bank Flipkart / Ace / My Zone / Neo / Magnus / Select / Other Axis
  if (combined.includes('axis')) {
    if (combined.includes('flipkart')) {
      return {
        id: 'axis-flipkart',
        label: 'Flipkart Axis Bank',
        matched: true,
        background:
          'linear-gradient(135deg, #111827 0%, #1E293B 45%, #831843 82%, #97144D 100%)',
        overlayPattern: SUBTLE_GRID_SVG,
        accentColor: '#FACC15',
        borderColor: 'rgba(250, 204, 21, 0.32)',
        motifText: 'flipkart',
        motifSubtext: 'AXIS',
        motifColor: 'rgba(250, 204, 21, 0.24)',
        accentBarGradient: 'linear-gradient(90deg, #FACC15, #97144D)'
      };
    }
    if (combined.includes('magnus')) {
      return {
        id: 'axis-magnus',
        label: 'Axis Magnus',
        matched: true,
        background:
          'radial-gradient(circle at 20% 20%, rgba(190, 24, 93, 0.28) 0%, transparent 50%), linear-gradient(135deg, #1C0A14 0%, #4A0E2E 52%, #0F172A 100%)',
        overlayPattern: BRUSHED_METAL_SVG,
        accentColor: '#F472B6',
        motifText: 'MAGNUS',
        motifColor: 'rgba(244, 114, 182, 0.22)',
        isMetal: true
      };
    }
    return {
      id: 'axis-burgundy',
      label: 'Axis Bank Burgundy',
      matched: true,
      background:
        'radial-gradient(circle at 85% 20%, rgba(225, 29, 72, 0.28) 0%, transparent 50%), linear-gradient(135deg, #2D0619 0%, #6D0E37 52%, #97144D 100%)',
      overlayPattern: SUBTLE_GRID_SVG,
      accentColor: '#FB7185',
      motifText: 'AXIS',
      motifColor: 'rgba(255, 255, 255, 0.16)',
      accentBarGradient: 'linear-gradient(90deg, #97144D, #EC4899)'
    };
  }

  // 4. IDFC First Bank (SWYP, Millennia, Classic, Select, Wealth, Power)
  if (combined.includes('idfc') || combined.includes('swyp')) {
    if (combined.includes('swyp')) {
      return {
        id: 'idfc-swyp',
        label: 'IDFC FIRST SWYP',
        matched: true,
        background:
          'radial-gradient(circle at 85% 20%, rgba(56, 189, 248, 0.30) 0%, transparent 45%), radial-gradient(circle at 15% 85%, rgba(236, 72, 153, 0.24) 0%, transparent 50%), linear-gradient(135deg, #0F172A 0%, #1E1B4B 52%, #312E81 100%)',
        overlayPattern: SUBTLE_GRID_SVG,
        accentColor: '#38BDF8',
        borderColor: 'rgba(56, 189, 248, 0.35)',
        motifText: 'SWYP',
        motifSubtext: 'FIRST',
        motifColor: 'rgba(255, 255, 255, 0.22)',
        accentBarGradient: 'linear-gradient(90deg, #38BDF8, #818CF8, #EC4899)'
      };
    }
    return {
      id: 'idfc-first',
      label: 'IDFC FIRST Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #450A0A 0%, #7F1D1D 48%, #991B1B 78%, #1E293B 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#F87171',
      motifText: 'FIRST',
      motifColor: 'rgba(255, 255, 255, 0.18)',
      accentBarGradient: 'linear-gradient(90deg, #DC2626, #991B1B)'
    };
  }

  // 5. HDFC Bank Variants
  if (combined.includes('hdfc')) {
    if (combined.includes('regalia')) {
      return {
        id: 'hdfc-regalia-gold',
        label: 'HDFC Regalia Gold',
        matched: true,
        background:
          'radial-gradient(circle at 80% 25%, rgba(245, 158, 11, 0.28) 0%, transparent 48%), linear-gradient(135deg, #0B1220 0%, #1E293B 50%, #451A03 100%)',
        overlayPattern: LUXURY_DIAMOND_SVG,
        accentColor: '#F59E0B',
        borderColor: 'rgba(245, 158, 11, 0.42)',
        motifText: 'REGALIA',
        motifSubtext: 'GOLD',
        motifColor: 'rgba(251, 191, 36, 0.26)',
        accentBarGradient: 'linear-gradient(90deg, #B45309, #FDE68A, #D97706)',
        isMetal: true
      };
    }
    if (combined.includes('swiggy')) {
      return {
        id: 'hdfc-swiggy',
        label: 'Swiggy HDFC',
        matched: true,
        background:
          'radial-gradient(circle at 90% 15%, rgba(251, 146, 60, 0.5) 0%, transparent 50%), linear-gradient(135deg, #18181B 0%, #431407 52%, #C2410C 100%)',
        overlayPattern: SUBTLE_GRID_SVG,
        accentColor: '#FB923C',
        motifText: 'Swiggy',
        motifColor: 'rgba(253, 186, 116, 0.28)',
        accentBarGradient: 'linear-gradient(90deg, #F97316, #EA580C)'
      };
    }
    if (combined.includes('tata neu') || combined.includes('tataneu')) {
      return {
        id: 'hdfc-tataneu',
        label: 'Tata Neu HDFC',
        matched: true,
        background:
          'radial-gradient(circle at 80% 25%, rgba(168, 85, 247, 0.42) 0%, transparent 52%), linear-gradient(135deg, #0F0A1F 0%, #2E1065 55%, #4C1D95 100%)',
        overlayPattern: SUBTLE_GRID_SVG,
        accentColor: '#C084FC',
        motifText: 'Neu',
        motifSubtext: 'TATA',
        motifColor: 'rgba(216, 180, 254, 0.26)',
        accentBarGradient: 'linear-gradient(90deg, #A855F7, #EC4899)'
      };
    }
    return {
      id: 'hdfc-classic',
      label: 'HDFC Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #001A4D 0%, #003366 55%, #1E3A8A 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#EF4444',
      motifText: 'HDFC',
      motifColor: 'rgba(255, 255, 255, 0.16)',
      accentBarGradient: 'linear-gradient(90deg, #004C8F 0%, #ED232A 100%)'
    };
  }

  // 6. ICICI Bank Variants
  if (combined.includes('icici')) {
    if (combined.includes('amazon')) {
      return {
        id: 'icici-amazon-pay',
        label: 'Amazon Pay ICICI',
        matched: true,
        background:
          'radial-gradient(circle at 82% 80%, rgba(245, 158, 11, 0.28) 0%, transparent 50%), linear-gradient(135deg, #0F172A 0%, #1F2937 52%, #111827 100%)',
        overlayPattern: BRUSHED_METAL_SVG,
        accentColor: '#F59E0B',
        borderColor: 'rgba(245, 158, 11, 0.35)',
        motifText: 'amazon',
        motifSubtext: 'pay',
        motifColor: 'rgba(251, 191, 36, 0.24)',
        accentBarGradient: 'linear-gradient(90deg, #F59E0B, #EA580C)'
      };
    }
    if (combined.includes('sapphiro')) {
      return {
        id: 'icici-sapphiro',
        label: 'ICICI Sapphiro',
        matched: true,
        background:
          'linear-gradient(135deg, #0C1445 0%, #1E3A8A 55%, #3730A3 100%)',
        overlayPattern: LUXURY_DIAMOND_SVG,
        accentColor: '#60A5FA',
        motifText: 'Sapphiro',
        motifColor: 'rgba(147, 197, 253, 0.22)'
      };
    }
    return {
      id: 'icici-coral',
      label: 'ICICI Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #3B1206 0%, #7C2D12 52%, #9A3412 100%)',
      overlayPattern: SUBTLE_GRID_SVG,
      accentColor: '#FB923C',
      motifText: 'ICICI',
      motifColor: 'rgba(255, 255, 255, 0.16)',
      accentBarGradient: 'linear-gradient(90deg, #F97316, #7C2D12)'
    };
  }

  // 7. SBI Card Variants
  if (combined.includes('sbi') || combined.includes('state bank')) {
    if (combined.includes('cashback')) {
      return {
        id: 'sbi-cashback',
        label: 'SBI Cashback',
        matched: true,
        background:
          'radial-gradient(circle at 80% 25%, rgba(168, 85, 247, 0.35) 0%, transparent 48%), radial-gradient(circle at 20% 80%, rgba(14, 165, 233, 0.32) 0%, transparent 50%), linear-gradient(135deg, #0F172A 0%, #1E3A8A 48%, #4C1D95 100%)',
        overlayPattern: SUBTLE_GRID_SVG,
        accentColor: '#38BDF8',
        borderColor: 'rgba(56, 189, 248, 0.38)',
        motifText: 'CASHBACK',
        motifSubtext: 'SBI',
        motifColor: 'rgba(186, 230, 253, 0.22)',
        accentBarGradient: 'linear-gradient(90deg, #0EA5E9, #6366F1, #A855F7)'
      };
    }
    return {
      id: 'sbi-blue',
      label: 'SBI Card',
      matched: true,
      background:
        'linear-gradient(135deg, #0C2340 0%, #1D4ED8 58%, #0284C7 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#38BDF8',
      motifText: 'SBI Card',
      motifColor: 'rgba(255, 255, 255, 0.16)',
      accentBarGradient: 'linear-gradient(90deg, #0284C7, #1E40AF)'
    };
  }

  // 8. Kotak Mahindra Bank
  if (combined.includes('kotak')) {
    return {
      id: 'kotak-red',
      label: 'Kotak Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #0F172A 0%, #1E293B 42%, #991B1B 82%, #DC2626 100%)',
      overlayPattern: SUBTLE_GRID_SVG,
      accentColor: '#EF4444',
      motifText: 'kotak',
      motifColor: 'rgba(255, 255, 255, 0.18)',
      accentBarGradient: 'linear-gradient(90deg, #DC2626, #0284C7)'
    };
  }

  // 9. IndusInd / RBL / Yes Bank / AU / Amex / HSBC
  if (combined.includes('amex') || combined.includes('american express')) {
    return {
      id: 'amex-plat',
      label: 'American Express',
      matched: true,
      background:
        'linear-gradient(135deg, #334155 0%, #1E293B 50%, #475569 100%)',
      overlayPattern: LUXURY_DIAMOND_SVG,
      accentColor: '#E2E8F0',
      motifText: 'AMEX',
      motifColor: 'rgba(255, 255, 255, 0.22)',
      isMetal: true
    };
  }

  if (combined.includes('indusind')) {
    return {
      id: 'indusind-maroon',
      label: 'IndusInd Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #1E1B4B 0%, #4C0519 55%, #881337 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#FB7185',
      motifText: 'IndusInd',
      motifColor: 'rgba(255, 255, 255, 0.18)'
    };
  }

  if (combined.includes('federal')) {
    return {
      id: 'federal-bank',
      label: 'Federal Bank',
      matched: true,
      background:
        'linear-gradient(135deg, #001F54 0%, #034078 60%, #1282A2 100%)',
      overlayPattern: BRUSHED_METAL_SVG,
      accentColor: '#F59E0B',
      motifText: 'FEDERAL',
      motifColor: 'rgba(255, 255, 255, 0.18)',
      accentBarGradient: 'linear-gradient(90deg, #034078, #F59E0B)'
    };
  }

  // Default fallback: keep user's chosen gradient
  return {
    id: 'custom',
    label: 'Custom Card',
    matched: false,
    background: card.gradient || 'linear-gradient(135deg, #1E293B 0%, #0F172A 60%, #334155 100%)',
    accentColor: card.accent || '#6366F1'
  };
}
