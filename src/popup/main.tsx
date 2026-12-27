import { render } from 'preact';
import '../ui/tokens.css';
import './popup.css';
import { Popup } from './Popup';

const root = document.getElementById('app');
if (root) {
  render(<Popup />, root);
}
