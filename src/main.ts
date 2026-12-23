import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource-variable/onest/wght.css';
import './styles.css';
import { App } from './app';
import { Screens } from './ui/screens';

const app = new App();
const screens = new Screens(app);
// The toy's shirt number is drawn with the display font, so wait for it briefly.
void Promise.race([document.fonts.load('40px "Bagel Fat One"'), new Promise((r) => setTimeout(r, 1500))]).then(() => screens.home());
