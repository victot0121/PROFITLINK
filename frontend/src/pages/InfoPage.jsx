import { Link } from "react-router-dom";
import {
  FiHelpCircle as CircleHelp,
} from "react-icons/fi";
import {
  PiSparkle as Sparkles,
} from "react-icons/pi";

const infoContent = {
  about: {
    eyebrow: "About us",
    title: "A place for good ideas to travel.",
    intro: "ProfitLink brings curious learners and independent creators together around useful digital products.",
    sections: [
      ["A little more possibility", "We believe knowledge should be easier to find and good work should find the people who need it. ProfitLink helps creators share digital resources and gives learners a welcoming place to discover their next step."],
      ["Built around people", "Behind every course, template, and guide is someone who put care into making it. We want the marketplace to feel thoughtful, clear, and supportive for everyone who uses it."],
      ["Learn. Share. Earn.", "Explore something useful, share what you know, or create a product of your own. There’s room to start wherever you are."]
    ],
  },
  help: {
    eyebrow: "Help center",
    title: "A hand when you need one.",
    intro: "Quick answers to common questions about discovering, buying, and accessing products on ProfitLink.",
    sections: [
      ["How do I buy a product?", "Create or log in to your account, open the product page, and select Get this product. Secure payment is handled through Paystack. We’ll confirm your payment before marking the purchase complete."],
      ["Where do I find my purchase?", "Log in to the same account used at checkout. Verified products appear in your purchases area and can be accessed according to the product’s download settings."],
      ["I need help with payment", "Keep your payment reference handy and contact our support team. Never share your password or full bank details in a support request."],
      ["How do I reset my password?", "Choose Forgot password on the login screen and enter your account email. We’ll send instructions if an active account exists."]
    ],
  },
  terms: {
    eyebrow: "The essentials",
    title: "Terms of service",
    intro: "These terms explain the basic rules for using ProfitLink. Have a question? Contact our support team before using the service.",
    sections: [
      ["Using ProfitLink", "You’re responsible for keeping your account details accurate and your sign-in credentials private. Use the marketplace lawfully and do not interfere with other users’ access."],
      ["Digital products and payments", "Product descriptions are provided to help you make an informed choice. Payments are processed by our payment provider. Access is granted only after payment verification."],
      ["Creator content", "Creators are responsible for the products they submit and must have the rights needed to offer them. Products may be reviewed, restricted, or removed if they breach marketplace rules."],
      ["Support and updates", "We may update these terms as the service changes. Continued use after an update means you accept the current terms."]
    ],
  },
  privacy: {
    eyebrow: "Your information",
    title: "Privacy policy",
    intro: "We aim to use your information responsibly and only for purposes that help operate and improve ProfitLink.",
    sections: [
      ["Information you provide", "Account details such as your name and email help us create and secure your account, respond to requests, and send important service messages."],
      ["Payments", "Payment details are handled by the payment provider. ProfitLink uses transaction references and payment status to confirm purchases and keep accurate records."],
      ["Security and retention", "We use safeguards designed to protect account and transaction information. No online service can promise absolute security; contact support if you suspect account misuse."],
      ["Your choices", "You can contact support with questions about your account information or privacy. We may retain records required to operate the service and meet legal obligations."]
    ],
  },
};

export function InfoPage({ kind }) {
  const content = infoContent[kind];
  return (
    <div className="page-shell info-page">
      <section className="info-hero" data-scroll-reveal>
        <span className="eyebrow">{content.eyebrow}</span>
        <h1>{content.title}</h1>
        <p>{content.intro}</p>
        <span className="info-hero-decoration"><Sparkles size={30} /></span>
      </section>
      <div className="info-content">
        {content.sections.map(([title, copy], index) => <section key={title} className="info-row" data-scroll-reveal><span className="info-index">0{index + 1}</span><div><h2>{title}</h2><p>{copy}</p></div></section>)}
        <div className="info-contact"><CircleHelp size={20} /><span>Still have a question? <Link to="/support">Contact our support team</Link>.</span></div>
      </div>
    </div>
  );
}
