export interface Icebreaker {
  en: string;
  bn: string;
}

export const MBSTU_ICEBREAKERS: readonly Icebreaker[] = [
  {
    en: 'Best cha spot near campus — drop your undefeated answer!',
    bn: 'ক্যাম্পাসের পাশে সবচেয়ে সেরা চায়ের দোকান কোনটা—নির্ভয়ে বলো!',
  },
  {
    en: 'Which hall has the best late-night adda vibe?',
    bn: 'কোন হলে রাতের আড্ডার ভাইব সবচেয়ে সেরা?',
  },
  {
    en: "CSE vs. ICT vs. Life Science — who's actually sleeping less this semester?",
    bn: 'সিএসই, আইসিটি নাকি লাইফ সায়েন্স—এই সেমিস্টারে আসলে কারা সবচেয়ে কম ঘুমাচ্ছে?',
  },
  {
    en: 'Favorite rainy-day spot around MBSTU?',
    bn: 'বৃষ্টির দিনে মাভাবিপ্রবি ক্যাম্পাসের সবচেয়ে প্রিয় জায়গা কোনটা?',
  },
  {
    en: "Campus food you could eat every day vs. one you'd ban forever?",
    bn: 'ক্যাম্পাসের কোন খাবার প্রতিদিন খেতে পারো, আর কোনটা চিরতরে ব্যান করবে?',
  },
  {
    en: 'Honest opinion: 8 AM classes should be illegal, yes or no?',
    bn: 'সত্যি করে বলো: সকাল ৮টার ক্লাস কি নিষিদ্ধ হওয়া উচিত?',
  },
  {
    en: 'Most underrated spot in Tangail outside campus?',
    bn: 'ক্যাম্পাসের বাইরে টাঙ্গাইলের সবচেয়ে আন্ডাররেটেড জায়গা কোনটা?',
  },
  {
    en: "What's your go-to song when walking back after a long lab?",
    bn: 'লম্বা ল্যাব শেষে ফেরার পথে কোন গানটা তোমার প্রথম পছন্দ?',
  },
  {
    en: 'If you could skip one assignment forever, which course is it?',
    bn: 'একটা অ্যাসাইনমেন্ট চিরতরে স্কিপ করতে পারলে কোন কোর্সটা বেছে নিতে?',
  },
  {
    en: 'Night owl or early bird during finals week?',
    bn: 'ফাইনালের সময় তুমি রাতজাগা নাকি ভোরবেলা পড়াশোনা করা মানুষ?',
  },
  {
    en: 'Evening walk at Santosh Dighi or Central Field?',
    bn: 'সন্ধ্যায় সন্তোষ দীঘি নাকি সেন্ট্রাল ফিল্ড—কোনটা বেশি ভালো?',
  },
  {
    en: 'Cafeteria singara vs. main gate-er cha — pick one!',
    bn: 'ক্যাফেটেরিয়ার সিঙ্গারা নাকি গেটের চা—একটা বেছে নাও!',
  },
  {
    en: 'Worst (or funniest) lab viva memory so far?',
    bn: 'ল্যাব ভাইভার সবচেয়ে ভয়াবহ বা মজার অভিজ্ঞতা কী?',
  },
  {
    en: 'Last time you pulled an all-nighter before a CT or lab report?',
    bn: 'শেষ কবে সিটি বা ল্যাব রিপোর্টের জন্য সারারাত জেগেছিলে?',
  },
  {
    en: 'Which season looks best at MBSTU campus?',
    bn: 'কোন ঋতুতে মাভাবিপ্রবি ক্যাম্পাস সবচেয়ে সুন্দর লাগে?',
  },
  {
    en: 'What is one struggle only MBSTU students truly understand?',
    bn: 'এমন একটা স্ট্রাগল বলো যা শুধু মাভাবিপ্রবির শিক্ষার্থীরাই বুঝবে!',
  },
  {
    en: 'Be honest: how strong is your rickshaw-mama bargaining game?',
    bn: 'সত্যি বলো: রিকশা মামার সাথে ভাড়া কমানোর স্কিল ১০-এ কত?',
  },
  {
    en: 'Hostel wifi or mobile data during exam night — which betrays you faster?',
    bn: 'পরীক্ষার আগের রাতে হলের ওয়াইফাই নাকি মোবাইল ডেটা—কোনটা আগে ধোঁকা দেয়?',
  },
];

export function pickRandomIcebreaker(excludeText?: string | null): Icebreaker {
  const candidates =
    excludeText && MBSTU_ICEBREAKERS.length > 1
      ? MBSTU_ICEBREAKERS.filter((item) => item.en !== excludeText)
      : MBSTU_ICEBREAKERS;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx] || MBSTU_ICEBREAKERS[0];
}
