export type AppLanguage = 'en' | 'ta';

const STORAGE_KEY = 'fintrack_language';

// Curated accurate English -> Tamil UI translation dictionary (numbers, currencies & dates are never altered)
const EN_TO_TA: Record<string, string> = {
  // Brand & Top Navigation
  'PERSONAL FINANCE': 'தனிப்பட்ட நிதி',
  'Secure personal finance': 'பாதுகாப்பான தனிப்பட்ட நிதி',
  'Dashboard': 'முகப்புப் பலகை',
  'Cashflow': 'பணப்புழக்கம்',
  'Cashflow Runway & Liquidity Planner': 'பணப்புழக்கம் & கையிருப்பு திட்டம்',
  'Track liquid funds, upcoming inflows, and exact pre-income timing shortfalls day by day': 'கையிருப்பு நிதி, வரவிருக்கும் வரவுகள் மற்றும் வருமானத்திற்கு முந்தைய பற்றாக்குறையை நாள் வாரியாக கண்காணிக்கவும்',
  'Available Liquid Funds': 'கிடைக்கும் கையிருப்பு நிதி',
  'Expected Inflows': 'எதிர்பார்க்கப்படும் வரவுகள்',
  'Scheduled Outflows': 'திட்டமிடப்பட்ட செலவுகள்',
  'Peak Cash Deficit': 'உச்ச பணப் பற்றாக்குறை',
  'Lowest Cash Runway': 'குறைந்தபட்ச கையிருப்பு',
  'Pre-Income vs Post-Income Cashflow Bridge': 'வருமானத்திற்கு முன் மற்றும் பின் பணப்புழக்க பாலம்',
  'Opening Liquid Balance': 'தொடக்க கையிருப்பு இருப்பு',
  'Closing Balance': 'இறுதி இருப்பு',
  'Add Planned Flow': 'திட்டமிட்ட பதிவைச் சேர்',
  'Transactions': 'பரிவர்த்தனைகள்',
  'Calendar': 'நாட்காட்டி',
  'Credit Cards': 'கடன் அட்டைகள்',
  'Accounts': 'கணக்குகள்',
  'Loans & EMI': 'கடன்கள் & EMI',
  'Loan & Emi': 'கடன்கள் & EMI',
  'Access': 'அணுகல்',
  'Settings': 'அமைப்புகள்',
  'Log Out': 'வெளியேறு',
  'Search': 'தேடு',
  'Search transactions': 'பரிவர்த்தனைகளைத் தேடு',
  'Upcoming Dues': 'வரவிருக்கும் நிலுவைகள்',
  'Dues Cleared': 'நிலுவைகள் செலுத்தப்பட்டன',
  'ENTERPRISE PLAN': 'நிறுவனத் திட்டம்',
  'PRO PLAN': 'புரோ திட்டம்',
  'FREE PLAN': 'இலவசத் திட்டம்',

  // Common Actions & Status
  'Save': 'சேமி',
  'Save Changes': 'மாற்றங்களைச் சேமி',
  'Cancel': 'ரத்து செய்',
  'Close': 'மூடு',
  'Delete': 'நீக்கு',
  'Remove': 'அகற்று',
  'Edit': 'திருத்து',
  'Update': 'புதுப்பி',
  'Add': 'சேர்',
  'Clear': 'அழி',
  'Reset': 'மீட்டமை',
  'Confirm': 'உறுதிப்படுத்து',
  'Submit': 'சமர்ப்பி',
  'Apply': 'பயன்படுத்து',
  'Download': 'பதிவிறக்கு',
  'Upload': 'பதிவேற்று',
  'Import': 'இறக்குமதி',
  'Export': 'ஏற்றுமதி',
  'Send Mail': 'மின்னஞ்சல் அனுப்பு',
  'Sending...': 'அனுப்புகிறது...',
  'Downloading...': 'பதிவிறக்குகிறது...',
  'Loading...': 'ஏற்றுகிறது...',
  'Processing...': 'செயலாக்கப்படுகிறது...',
  'Recording...': 'பதிவு செய்கிறது...',
  'Expand': 'விரிவாக்கு',
  'Hide': 'மறை',
  'Show': 'காட்டு',
  'View': 'பார்',
  'All': 'அனைத்தும்',
  'Active': 'செயலில்',
  'Inactive': 'செயலற்றது',
  'Completed': 'முடிந்தது',
  'Pending': 'நிலுவையில்',
  'Paid': 'செலுத்தப்பட்டது',
  'Due': 'செலுத்த வேண்டியது',
  'Overdue': 'காலம் கடந்தது',
  'Settled': 'தீர்க்கப்பட்டது',
  'No Due': 'நிலுவை இல்லை',
  'Yes': 'ஆம்',
  'No': 'இல்லை',
  'ON': 'இயக்கம்',
  'OFF': 'அணைப்பு',
  'Freeze': 'முடக்கு',
  'Unfreeze': 'முடக்கத்தை நீக்கு',
  'FROZEN': 'முடக்கப்பட்டது',
  'Account Frozen': 'கணக்கு முடக்கப்பட்டது',
  'Hidden': 'மறைக்கப்பட்டது',
  'Optional': 'விருப்பத்திற்குரியது',
  'Today': 'இன்று',
  'Current Year': 'தற்போதைய ஆண்டு',
  'Full Year': 'முழு ஆண்டு',
  'Overall': 'மொத்தம்',
  'Total': 'மொத்தம்',
  'Monthly': 'மாதாந்திரம்',
  'Yearly': 'ஆண்டுதோறும்',
  'Summary': 'சுருக்கம்',
  'Details': 'விவரங்கள்',
  'Breakdown': 'விவரிப்பு',
  'Status': 'நிலை',
  'Actions': 'செயல்கள்',
  'Notes': 'குறிப்புகள்',
  'Description': 'விவரம்',
  'Category': 'வகை',
  'Subcategory': 'துணை வகை',
  'Date': 'தேதி',
  'Amount': 'தொகை',
  'Payment Mode': 'கட்டண முறை',
  'Paid Via': 'செலுத்திய முறை',
  'PAID VIA': 'செலுத்திய முறை',
  'Cash': 'ரொக்கம்',
  'Debit Card': 'பற்று அட்டை',
  'Credit Card': 'கடன் அட்டை',
  'Net Banking': 'நெட் பேங்கிங்',
  'Net Banking / NEFT': 'நெட் பேங்கிங் / NEFT',
  'Bank Auto-Debit': 'வங்கி தானியங்கி கழிப்பு',
  'Other': 'மற்றவை',
  'General': 'பொது',

  // Dashboard
  'Syncing your financial overview': 'உங்கள் நிதி விவரங்கள் ஒத்திசைக்கப்படுகின்றன',
  'Loading live balances, billing cycles, loans & budgets...': 'நேரடி இருப்பு, பில்லிங் சுழற்சி, கடன்கள் & பட்ஜெட்கள் ஏற்றப்படுகின்றன...',
  'Net Worth': 'நிகர சொத்து மதிப்பு',
  'Total Assets': 'மொத்த சொத்துக்கள்',
  'Total Liabilities': 'மொத்த கடன்கள்',
  'Income': 'வருமானம்',
  'Expense': 'செலவு',
  'Expenses': 'செலவுகள்',
  'Savings': 'சேமிப்பு',
  'Budget': 'பட்ஜெட்',
  'Actual': 'உண்மையானது',
  'Expected': 'எதிர்பார்க்கப்படுவது',
  'Expected Amounts': 'எதிர்பார்க்கப்படும் தொகைகள்',
  'Credit Card Overview': 'கடன் அட்டை சுருக்கம்',
  'Credit Card Usage Graph': 'கடன் அட்டை பயன்பாட்டு வரைபடம்',
  'All Cards (Combined)': 'அனைத்து அட்டைகள் (ஒன்றிணைந்தது)',
  'All Cards': 'அனைத்து அட்டைகள்',
  'Billed Only': 'பில் ஆனவை மட்டும்',
  'All Spends': 'அனைத்து செலவுகள்',
  'Show Graph': 'வரைபடம் காட்டு',
  'Hide Graph': 'வரைபடம் மறை',
  'No credit cards added yet': 'இன்னும் கடன் அட்டைகள் சேர்க்கப்படவில்லை',

  // Calendar
  'Financial calendar': 'நிதி நாட்காட்டி',
  'Money in': 'வரவு',
  'Money out': 'செலவு',
  'Merged': 'இணைக்கப்பட்டது',
  'Not Merged': 'இணைக்கப்படவில்லை',
  'Due Amount': 'செலுத்த வேண்டிய தொகை',
  'DUE AMOUNT': 'செலுத்த வேண்டிய தொகை',
  '✓ paid': '✓ செலுத்தப்பட்டது',
  '✓ no due': '✓ நிலுவை இல்லை',
  '⏱ due': '⏱ செலுத்த வேண்டும்',
  '⚠ overdue': '⚠ காலம் கடந்தது',
  '✓ completed': '✓ முடிந்தது',
  'No activities on this date': 'இந்தத் தேதியில் செயல்பாடுகள் இல்லை',
  'Tap below to record an entry': 'புதிய பதிவைச் சேர்க்க கீழே தட்டவும்',
  'Record Actual': 'உண்மையான பதிவு',
  'Add Expected': 'எதிர்பார்த்ததைச் சேர்',
  'No transactions or EMIs for this cycle.': 'இந்த சுழற்சியில் பரிவர்த்தனைகள் அல்லது EMI இல்லை.',

  // Credit Cards
  'Credit Cards & Statements': 'கடன் அட்டைகள் & அறிக்கைகள்',
  'Track real credit expenditures, utilization %, statements & live payments in real-time': 'உண்மையான கடன் செலவுகள், பயன்பாட்டு %, அறிக்கைகள் & நேரடி கட்டணங்களைக் கண்காணிக்கவும்',
  'Your Active Cards': 'உங்கள் செயலில் உள்ள அட்டைகள்',
  'Add Card': 'அட்டை சேர்',
  'Add Spend': 'செலவு சேர்',
  'Pay Bill': 'பில் செலுத்து',
  'Pay Full': 'முழுமையாகச் செலுத்து',
  'Confirm Payment': 'கட்டணத்தை உறுதிப்படுத்து',
  'Record Bill Payment': 'பில் கட்டணத்தைப் பதிவு செய்',
  'Total Limit': 'மொத்த வரம்பு',
  'TOTAL LIMIT': 'மொத்த வரம்பு',
  'Card Outstanding': 'அட்டை நிலுவை',
  'CARD OUTSTANDING': 'அட்டை நிலுவை',
  'Available Limit': 'கிடைக்கும் வரம்பு',
  'Bill Date': 'பில் தேதி',
  'BILL DATE': 'பில் தேதி',
  'Due Date': 'கடைசி தேதி',
  'DUE DATE': 'கடைசி தேதி',
  'Monthly EMI': 'மாதாந்திர EMI',
  'Loan Blocked': 'கடன் முடக்கம்',
  'Category Spending Breakdown': 'வகை வாரியான செலவு விவரம்',
  'Calculation Mode:': 'கணக்கீட்டு முறை:',
  'Spends Only': 'செலவுகள் மட்டும்',
  'With Loans & EMI': 'கடன்கள் & EMI உடன்',
  'Hover to flip ↻': 'திருப்ப நகர்த்தவும் ↻',
  'Slide to choose payment %': 'கட்டண சதவீதத்தைத் தேர்ந்தெடுக்கவும்',
  'Update Manual Outstanding': 'நிலுவைத் தொகையைப் புதுப்பி',
  'Save Outstanding': 'நிலுவையைச் சேமி',
  'All caught up! Current outstanding balance is ₹0.': 'எல்லாம் செலுத்தப்பட்டுவிட்டது! தற்போதைய நிலுவை ₹0.',
  'No spending recorded on this card for the selected period.': 'தேர்ந்தெடுக்கப்பட்ட காலத்தில் இந்த அட்டையில் செலவு எதுவும் பதிவு செய்யப்படவில்லை.',

  // Transactions
  'Add Transaction': 'பரிவர்த்தனை சேர்',
  'Update Transaction': 'பரிவர்த்தனை புதுப்பி',
  'Modify transaction details in your personal financial record': 'உங்கள் தனிப்பட்ட நிதிப் பதிவில் பரிவர்த்தனை விவரங்களை மாற்றவும்',
  'Record a new transaction in your personal financial record': 'உங்கள் தனிப்பட்ட நிதிப் பதிவில் புதிய பரிவர்த்தனையைச் சேர்க்கவும்',
  'Description / Notes': 'விவரம் / குறிப்புகள்',
  'Custom Subcategory Name': 'தனிப்பயன் துணை வகைப் பெயர்',
  'Select UPI App': 'UPI செயலியைத் தேர்ந்தெடு',
  'Transaction Updated': 'பரிவர்த்தனை புதுப்பிக்கப்பட்டது',
  'Transaction Recorded': 'பரிவர்த்தனை பதிவு செய்யப்பட்டது',

  // Loans & EMI
  'Add Loan': 'கடன் சேர்',
  'My Loan': 'என் கடன்',
  'Not My Loan': 'என் கடன் அல்ல',
  'Lender': 'கடன் வழங்குநர்',
  'Principal': 'அசல் தொகை',
  'Principal Amount': 'அசல் தொகை',
  'Interest': 'வட்டி',
  'Interest Rate': 'வட்டி விகிதம்',
  'Loan Amount': 'கடன் தொகை',
  'EMI Amount': 'EMI தொகை',
  'Start Date': 'தொடக்க தேதி',
  'End Date': 'முடிவு தேதி',
  'Remaining': 'மீதமுள்ளது',
  'Pay EMI': 'EMI செலுத்து',
  'Pay EMI & Record': 'EMI செலுத்தி பதிவு செய்',
  'Mark Next Paid': 'அடுத்ததை செலுத்தியதாகக் குறி',
  'Current Month': 'தற்போதைய மாதம்',
  'Next Month': 'அடுத்த மாதம்',

  // Settings
  'Settings & Preferences': 'அமைப்புகள் & விருப்பங்கள்',
  'Manage your profile photo, visual appearance, real-time currency conversion & defaults': 'உங்கள் சுயவிவரப் படம், தோற்றம், நேரடி நாணய மாற்றம் & இயல்புநிலைகளை நிர்வகிக்கவும்',
  'Profile Information': 'சுயவிவரத் தகவல்',
  'Photo, identity & contact details': 'படம், அடையாளம் & தொடர்பு விவரங்கள்',
  'Appearance & Theme': 'தோற்றம் & தீம்',
  'Appearance & Theme Mode': 'தோற்றம் & தீம் முறை',
  'Dark, Light & system mode': 'இருண்ட, ஒளி & கணினி முறை',
  'Dark Mode': 'இருண்ட முறை',
  'Light Mode': 'ஒளி முறை',
  'System Default': 'கணினி இயல்புநிலை',
  'Language': 'மொழி',
  'Choose your preferred display language across the entire website': 'முழு இணையதளத்திற்கும் விருப்பமான மொழியைத் தேர்ந்தெடுக்கவும்',
  'Currency & System': 'நாணயம் & கணினி',
  'Live FX rates & date/number formats': 'நேரடி மாற்று விகிதம் & தேதி/எண் வடிவம்',
  'Real-Time Currency & System': 'நேரடி நாணயம் & கணினி',
  'Sync Rates': 'விகிதங்களை ஒத்திசை',
  'Default Preferences': 'இயல்புநிலை விருப்பங்கள்',
  'Default transaction type & category': 'இயல்புநிலை பரிவர்த்தனை வகை & பிரிவு',
  'Notifications & Reports': 'அறிவிப்புகள் & அறிக்கைகள்',
  'Alert matrix, EOD & due reminders': 'எச்சரிக்கைகள், தினசரி & நிலுவை நினைவூட்டல்கள்',
  'Audio Chimes': 'ஒலி அறிவிப்புகள்',
  'Software notification sound tones': 'மென்பொருள் அறிவிப்பு ஒலி வகைகள்',
  'Data & Backup Export': 'தரவு & காப்பு ஏற்றுமதி',
  'Data Management & Export': 'தரவு மேலாண்மை & ஏற்றுமதி',
  'CSV export & full JSON workspace backup': 'CSV ஏற்றுமதி & முழு JSON காப்பு',
  'Export Data & Backup': 'தரவு ஏற்றுமதி & காப்பு',
  'Choose the format(s) you want, then download directly or email them to the Admin account.': 'தேவையான வடிவத்தைத் தேர்ந்தெடுத்து, நேரடியாகப் பதிவிறக்கவும் அல்லது நிர்வாகி மின்னஞ்சலுக்கு அனுப்பவும்.',
  'CSV File': 'CSV கோப்பு',
  'JSON Backup': 'JSON காப்பு',
  'Full workspace snapshot': 'முழு பணியிட நகல்',
  'Import Full Workspace (JSON)': 'முழு பணியிட இறக்குமதி (JSON)',
  'Import JSON': 'JSON இறக்குமதி',
  'Security & Password': 'பாதுகாப்பு & கடவுச்சொல்',
  'Update account password safely': 'கணக்குக் கடவுச்சொல்லைப் பாதுகாப்பாக மாற்றவும்',
  'Section Resets': 'பிரிவு மீட்டமைப்பு',
  'Reset budgets, ledger or full app': 'பட்ஜெட், பதிவேடு அல்லது முழு செயலியை மீட்டமை',
  'SMS Auto-Track': 'SMS தானியங்கி கண்காணிப்பு',
  'iOS / Android webhook automation': 'iOS / Android வெப்ஹுக் தானியங்கு',
  'Subscription & Plans': 'சந்தா & திட்டங்கள்',
  'View quotas & upgrade packages': 'வரம்புகள் & மேம்படுத்தல் திட்டங்களைப் பார்க்கவும்',
  'Profile Photo': 'சுயவிவரப் படம்',
  'Change Photo': 'படத்தை மாற்று',

  // Auth / Login / Sign Up
  'User login': 'பயனர் உள்நுழைவு',
  'Admin login': 'நிர்வாகி உள்நுழைவு',
  'Email or Member ID': 'மின்னஞ்சல் அல்லது உறுப்பினர் எண்',
  'Password': 'கடவுச்சொல்',
  'Enter your password': 'உங்கள் கடவுச்சொல்லை உள்ளிடவும்',
  'Sign in securely': 'பாதுகாப்பாக உள்நுழைக',
  'Create account': 'கணக்கை உருவாக்கு',
  'Enter admin portal': 'நிர்வாகப் பகுதிக்குள் நுழைக',
  'New to FinTrack? Create an account': 'FinTrack-க்கு புதியவரா? கணக்கை உருவாக்கவும்',
  'Already have an account? Sign in': 'ஏற்கனவே கணக்கு உள்ளதா? உள்நுழைக',
  'Sign in to your personal or shared account': 'உங்கள் தனிப்பட்ட அல்லது பகிரப்பட்ட கணக்கில் உள்நுழைக',
  'Smart clarity for every rupee you own.': 'உங்கள் ஒவ்வொரு ரூபாய்க்கும் தெளிவான நிதி வழிகாட்டல்.',
  'Command center for platform control.': 'தளத்தைக் கட்டுப்படுத்தும் மையம்.',
  'Live Portfolio Sync': 'நேரடி தொகுப்பு ஒத்திசைவு',
  'Card Billing Cycles': 'அட்டை பில்லிங் சுழற்சிகள்',
  'Auto-Synced': 'தானியங்கி ஒத்திசைவு',
  'Encrypted': 'மறைகுறியாக்கப்பட்டது',
  'Multi-Device Sync': 'பல சாதன ஒத்திசைவு',

  // AI Chat
  'Ask or Record in Tamil / English': 'தமிழ் / ஆங்கிலத்தில் கேளுங்கள் அல்லது பதிவு செய்யுங்கள்',
  'This month spending?': 'இந்த மாத செலவு எவ்வளவு?',
  'My active loans?': 'என் செயலில் உள்ள கடன்கள்?',
  'Message or speak in English...': 'தமிழ் அல்லது ஆங்கிலத்தில் தட்டச்சு செய்க...',
  'Message or speak in Tamil...': 'தமிழில் தட்டச்சு செய்யவும் அல்லது பேசவும்...',
  'Live • Gemini Assistant': 'நேரலை • Gemini உதவியாளர்',
  'Clear chat': 'உரையாடலை அழி'
};

// Lowercase lookup map for fast case-insensitive matching
const EN_TO_TA_LOWER: Record<string, string> = {};
Object.entries(EN_TO_TA).forEach(([k, v]) => {
  EN_TO_TA_LOWER[k.trim().toLowerCase()] = v;
});

const originalTextNodes = new WeakMap<Text, string>();
const originalPlaceholders = new WeakMap<Element, string>();
const originalTitles = new WeakMap<Element, string>();
let observer: MutationObserver | null = null;

export const getAppLanguage = (): AppLanguage => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
};

export const translateStringToTamil = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  // Never touch pure numbers, currency strings, dates, or symbols
  if (/^[\d\s₹$,.+\-*/%():•/–—]+$/.test(trimmed)) return raw;

  const exact = EN_TO_TA_LOWER[trimmed.toLowerCase()];
  if (exact) {
    return raw.replace(trimmed, exact);
  }

  // Dynamic pattern translations keeping numbers untouched
  const pctMatch = trimmed.match(/^([\d.]+)%\s+used$/i);
  if (pctMatch) return raw.replace(trimmed, `${pctMatch[1]}% பயன்படுத்தப்பட்டது`);

  const pctOutMatch = trimmed.match(/^(\d+)%\s+of\s+outstanding$/i);
  if (pctOutMatch) return raw.replace(trimmed, `நிலுவையில் ${pctOutMatch[1]}%`);

  const maxMatch = trimmed.match(/^Max:\s*(.+)$/i);
  if (maxMatch) return raw.replace(trimmed, `அதிகபட்சம்: ${maxMatch[1]}`);

  const availMatch = trimmed.match(/^Avail:\s*(.*)$/i);
  if (availMatch) return raw.replace(trimmed, `கிடைக்கும்: ${availMatch[1]}`);

  const totalMatch = trimmed.match(/^Total:\s*(.*)$/i);
  if (totalMatch) return raw.replace(trimmed, `மொத்தம்: ${totalMatch[1]}`);

  const upcomingMatch = trimmed.match(/^Upcoming Dues\s*\((\d+)\)$/i);
  if (upcomingMatch) return raw.replace(trimmed, `வரவிருக்கும் நிலுவைகள் (${upcomingMatch[1]})`);

  const activeCardsMatch = trimmed.match(/^Your Active Cards\s*\((\d+)\)$/i);
  if (activeCardsMatch) return raw.replace(trimmed, `உங்கள் செயலில் உள்ள அட்டைகள் (${activeCardsMatch[1]})`);

  const catBreakMatch = trimmed.match(/^Category Spending Breakdown\s*\((\d+)\)$/i);
  if (catBreakMatch) return raw.replace(trimmed, `வகை வாரியான செலவு விவரம் (${catBreakMatch[1]})`);

  const itemsMatch = trimmed.match(/^(\d+)\s+items?\s*•\s*(Expand|Hide)$/i);
  if (itemsMatch) {
    return raw.replace(trimmed, `${itemsMatch[1]} உருப்படிகள் • ${itemsMatch[2].toLowerCase() === 'expand' ? 'விரிவாக்கு' : 'மறை'}`);
  }

  const schedMatch = trimmed.match(/^(\d+)\s+scheduled activities$/i);
  if (schedMatch) return raw.replace(trimmed, `${schedMatch[1]} திட்டமிட்ட செயல்பாடுகள்`);

  const duePrefixMatch = trimmed.match(/^Due:\s*(.+)$/i);
  if (duePrefixMatch) return raw.replace(trimmed, `நிலுவை: ${duePrefixMatch[1]}`);

  return raw;
};

const shouldSkipNode = (node: Node): boolean => {
  const parent = node.parentElement;
  if (!parent) return true;
  const tag = parent.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'CODE' || tag === 'TEXTAREA') return true;
  if (parent.closest('[data-no-translate="true"]')) return true;
  return false;
};

const applyLanguageToSubtree = (root: Node, lang: AppLanguage) => {
  if (typeof document === 'undefined') return;

  // Text nodes
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current: Node | null = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    if (!shouldSkipNode(textNode)) {
      if (lang === 'ta') {
        if (!originalTextNodes.has(textNode)) {
          originalTextNodes.set(textNode, textNode.nodeValue || '');
        }
        const orig = originalTextNodes.get(textNode) || '';
        const translated = translateStringToTamil(orig);
        if (textNode.nodeValue !== translated) {
          textNode.nodeValue = translated;
        }
      } else {
        const orig = originalTextNodes.get(textNode);
        if (orig !== undefined && textNode.nodeValue !== orig) {
          textNode.nodeValue = orig;
        }
      }
    }
    current = walker.nextNode();
  }

  // Placeholder & title attributes
  if (root instanceof Element || root === document.body) {
    const container = root instanceof Element ? root : document.body;
    container.querySelectorAll('[placeholder], [title]').forEach(el => {
      if (el.closest('[data-no-translate="true"]')) return;
      const ph = el.getAttribute('placeholder');
      if (ph !== null) {
        if (lang === 'ta') {
          if (!originalPlaceholders.has(el)) originalPlaceholders.set(el, ph);
          const origPh = originalPlaceholders.get(el) || '';
          const nextPh = translateStringToTamil(origPh);
          if (ph !== nextPh) el.setAttribute('placeholder', nextPh);
        } else {
          const origPh = originalPlaceholders.get(el);
          if (origPh !== undefined && ph !== origPh) el.setAttribute('placeholder', origPh);
        }
      }
      const ttl = el.getAttribute('title');
      if (ttl !== null) {
        if (lang === 'ta') {
          if (!originalTitles.has(el)) originalTitles.set(el, ttl);
          const origTtl = originalTitles.get(el) || '';
          const nextTtl = translateStringToTamil(origTtl);
          if (ttl !== nextTtl) el.setAttribute('title', nextTtl);
        } else {
          const origTtl = originalTitles.get(el);
          if (origTtl !== undefined && ttl !== origTtl) el.setAttribute('title', origTtl);
        }
      }
    });
  }
};

export const applyAppLanguage = (lang: AppLanguage) => {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang === 'ta' ? 'ta' : 'en';
  applyLanguageToSubtree(document.body, lang);
};

export const setAppLanguage = (lang: AppLanguage) => {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  applyAppLanguage(lang);
  window.dispatchEvent(new CustomEvent('fintrack-language-changed', { detail: lang }));
};

export const initLanguageService = () => {
  if (typeof document === 'undefined') return;
  const lang = getAppLanguage();
  if (lang === 'ta') {
    applyAppLanguage('ta');
  }

  if (observer) return;
  observer = new MutationObserver(mutations => {
    if (getAppLanguage() !== 'ta') return;
    mutations.forEach(m => {
      if (m.type === 'childList') {
        m.addedNodes.forEach(node => {
          applyLanguageToSubtree(node, 'ta');
        });
      }
    });
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
};
