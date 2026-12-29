import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource-variable/onest/wght.css';
import './styles.css';
import { App } from './app';
import { stayAwake } from './ui/awake';
import { phoneTip } from './ui/phone-tip';
import { Screens } from './ui/screens';

stayAwake();
const app = new App();
const screens = new Screens(app);
// The toy's shirt number is drawn with the display font; wait only briefly so slow connections never stall.
void Promise.race([document.fonts.load('40px "Bagel Fat One"'), new Promise((r) => setTimeout(r, 250))]).then(() => { screens.home(); phoneTip(); });
