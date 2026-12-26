import type { Draft } from "./store.ts";

const HOUR = 3_600_000;
const mail = (hours: number, fromName: string, fromEmail: string, subject: string, text: string, extra: Partial<Draft> = {}): Draft => ({
  source: "sample", fromName, fromEmail, replyTo: "", subject, text, links: [], attachments: [], authFailures: [], date: new Date(Date.now() - hours * HOUR).toISOString(), ...extra,
});

/** Invented messages, scored by the real detector when they're added. */
export const samples = (): Draft[] => [
  mail(1, "PayPal Support", "service@paypa1-secure.com", "Your account has been limited", "We noticed unusual activity. Your account has been limited until you verify your identity.\n\nConfirm your payment details within 24 hours to avoid losing access.", { links: [{ href: "https://paypa1-secure.com/verify", label: "www.paypal.com" }], authFailures: ["spf", "dmarc"] }),
  mail(3, "Asha Verma", "asha@fernhillstudio.example", "Friday's client review", "Hi, can you send me the slides from yesterday? I want to go through the pricing section before the client call on Friday.\n\nThanks,\nAsha"),
  mail(6, "Head Office", "director.office@mailbox.example", "Quick favour", "Are you available? I'm in a meeting and can't talk. I need you to buy 5 gift cards for a client today. Send me the codes when you have them and I'll pay you back.", { replyTo: "ceo.private@gmail.com" }),
  mail(20, "Harbour Dental", "reception@harbourdental.example", "Appointment reminder", "Reminder: you have an appointment on Tuesday at 10:15. Reply to this email or call us if you need to change it."),
  mail(27, "Lucky Draw", "winner@bonus-claims.top", "CONGRATULATIONS you have been SELECTED", "You've been selected to receive a FREE iPhone!!! Claim your prize now, limited time offer. Click here: http://bonus-claims.top/claim"),
  mail(31, "City Power", "billing@citypower.example", "Your November bill", "Your electricity bill for November is ready. Amount due: $82.14 on 5 December. It will be paid automatically by direct debit, so there's nothing you need to do."),
  mail(49, "Remote Jobs", "hr@easywork.icu", "Part-time job, $300 per day", "Hello! We saw your profile and offer a part-time remote job, $300 per day, no experience needed. Contact our manager on Telegram to start today."),
  mail(55, "Sam Okoro", "sam@okoro.example", "Saturday", "Mum says bring the big cooler on Saturday. We're leaving at 9 so don't be late like last time. Did you find the tent poles?"),
  mail(74, "Online Pharmacy", "sales@rx-direct.shop", "Lowest prices on meds", "Get V1agra and Cial1s at the lowest prices. No prescription needed. Order now and save 80%!!"),
  mail(98, "Lena Fischer", "lena@openbuild.example", "Re: release notes", "I pushed the changes you asked for and updated the release notes. The tests pass on my machine. Could you have a look on Monday before we ship?"),
];
