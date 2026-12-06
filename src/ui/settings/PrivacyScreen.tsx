import { PageHeader } from '../kit';
import { AppInfo } from '../appInfo';

export function PrivacyScreen() {
  return (
    <>
      <PageHeader title="Privacy" back={() => history.back()} />
      <div className="page">
        <div className="page-narrow stack">
          <div className="card card-pad stack">
            <h3>No accounts, no tracking</h3>
            <p>Homeroom has no sign-up, no analytics, no ads and no third-party scripts. The developer never receives your data.</p>
          </div>
          <div className="card card-pad stack">
            <h3>Encrypted in this browser</h3>
            <p>Chats, servers, tokens and settings are stored in this browser’s IndexedDB, encrypted with AES-256-GCM. The key is derived from your passcode (PBKDF2-SHA256, 310,000 iterations) and is only kept in memory while Homeroom is unlocked.</p>
          </div>
          <div className="card card-pad stack">
            <h3>On-device models</h3>
            <p>Models run inside your browser with llama.cpp (WebAssembly and WebGPU). Your messages never leave your device. Model files are stored in this site’s private storage.</p>
          </div>
          <div className="card card-pad stack">
            <h3>Your own servers</h3>
            <p>When you chat with a server you added, your messages go only to that server. Your passcode and profile are never sent to it.</p>
          </div>
          <div className="card card-pad stack">
            <h3>Hugging Face</h3>
            <p>Model searches and downloads go to huggingface.co. Your optional access token is sent only to huggingface.co.</p>
          </div>
          <div className="card card-pad stack">
            <h3>Deleting your data</h3>
            <p>Settings → Reset Homeroom erases everything. Clearing this site’s data in your browser does the same.</p>
          </div>
          <a href={AppInfo.privacyPolicyURL} target="_blank" rel="noopener noreferrer" className="list-row">
            <div className="main"><div className="title">Privacy policy</div></div>
          </a>
        </div>
      </div>
    </>
  );
}
