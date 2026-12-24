import '@fontsource/dela-gothic-one/latin-400.css'; import '@fontsource-variable/hanken-grotesk'; import '@fontsource/special-elite/latin-400.css';
import './style.css';
import { Component, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Route, Switch, useLocation } from 'wouter';
import { useStore } from './core/store';
import { Guided } from './pages/Guided';
import { Home } from './pages/Home';
import { About, Privacy } from './pages/Info';

const Missing = () => <main className="plain narrow"><h1>Nothing at this address</h1><Link className="btn" href="/">Go to the booth</Link></main>;
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <main className="plain narrow"><h1>Something broke</h1><p>Your browser may be missing a feature the booth needs. Reload to try again.</p><button className="btn" onClick={() => location.assign('/')}>Reload</button></main> : this.props.children; } }

function App() {
  const [path] = useLocation(), toast = useStore(s => s.toast), first = path === '/welcome', guest = path.match(/^\/j\/([\w-]+)$/), guided = path === '/' || !!guest;
  useEffect(() => { scrollTo(0, 0); }, [path]);
  return <Guard key={guided ? 'guided' : path}><header className={'site-head' + (first ? ' on-pink' : '')}><Link href="/" className="wordmark">DEDBOOTH</Link><nav aria-label="Main"><Link href="/welcome">How it works</Link></nav><Link href="/" className="btn small">Open the booth</Link></header>
    {guided ? <Guided id={guest?.[1]} /> : <Switch><Route path="/welcome" component={Home} /><Route path="/about" component={About} /><Route path="/privacy" component={Privacy} /><Route component={Missing} /></Switch>}
    <footer className="site-foot"><span className="wordmark">DEDBOOTH</span><nav aria-label="Footer"><Link href="/welcome">How it works</Link><Link href="/about">About</Link><Link href="/privacy">Privacy</Link></nav></footer>
    <div className="toast" role="status" data-on={!!toast}>{toast}</div></Guard>;
}
createRoot(document.getElementById('root')!).render(<App />);
