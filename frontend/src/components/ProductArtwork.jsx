import {
  FiBookOpen as BookOpen,
  FiFileText as FileText,
  FiPlay as Play,
  FiZap as Zap,
} from "react-icons/fi";
import {
  PiGraduationCap as GraduationCap,
  PiSparkle as Sparkles,
} from "react-icons/pi";

const productArt = {
  course: ["art-violet", GraduationCap, "Learn something powerful"],
  ebook: ["art-blue", BookOpen, "Ideas worth keeping"],
  video: ["art-coral", Play, "Your next big skill"],
  software: ["art-green", Zap, "Make work flow"],
  template: ["art-gold", FileText, "Create with confidence"],
  other: ["art-violet", Sparkles, "Made by a creator"],
};

export function ProductArtwork({ product, large = false }) {
  const [theme, Icon, caption] = productArt[product?.productType] || productArt.other;
  return (
    <div className={`product-art ${theme}${large ? " product-art-large" : ""}`}>
      <div className="art-orbit art-orbit-one" />
      <div className="art-orbit art-orbit-two" />
      <div className="art-cover">
        <span className="art-cover-kicker">PROFITLINK / CREATOR PICK</span>
        <Icon size={large ? 62 : 42} strokeWidth={1.6} />
        <span className="art-cover-caption">{caption}</span>
      </div>
      <span className="art-spark art-spark-one">✦</span>
      <span className="art-spark art-spark-two">✧</span>
    </div>
  );
}
