import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { EASE } from "./ease";

let initialized = false;

export function initGsap() {
  if (!initialized) {
    initialized = true;
    gsap.registerPlugin(CustomEase);
    gsap.registerEase(EASE.move, gsap.parseEase("power3.inOut"));
    CustomEase.create(EASE.arrive, "0.23, 1, 0.32, 1");
  }
  return { CustomEase, gsap };
}

initGsap();

export { CustomEase, gsap };
