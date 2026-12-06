import { PageHeader } from '../kit';
import { AppInfo } from '../appInfo';

const MIT = (copyright: string) => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const ACKS = [
  { name: 'llama.cpp', license: 'MIT', copyright: 'Copyright (c) 2023-2026 The ggml authors', note: 'On-device inference engine.' },
  { name: 'wllama', license: 'MIT', copyright: 'Copyright (c) 2024 Xuan Son NGUYEN', note: 'llama.cpp for WebAssembly.' },
  { name: 'PocketPal AI', license: 'MIT', copyright: 'Copyright (c) 2024 Asghar Ghorbani', note: 'Homeroom’s model management design is inspired by PocketPal AI. No code was copied.' },
  { name: 'React', license: 'MIT', copyright: 'Copyright (c) Meta Platforms, Inc. and affiliates.', note: 'User interface library.' },
];

export function AboutScreen() {
  return (
    <>
      <PageHeader title="About" back={() => history.back()} />
      <div className="page">
        <div className="page-narrow stack">
          <div className="card card-pad stack">
            <h2>{AppInfo.name}</h2>
            <span className="badge">{AppInfo.version}</span>
            <p className="muted">Private AI chat: on-device models or your own server.</p>
          </div>
          <section className="section">
            <div className="section-title">Acknowledgements</div>
            {ACKS.map((a) => (
              <div key={a.name} className="card card-pad stack" style={{ marginBottom: 12 }}>
                <div className="row"><strong>{a.name}</strong> — {a.license}</div>
                <div className="muted small">{a.copyright}</div>
                <div className="muted small">{a.note}</div>
                <details>
                  <summary>License text</summary>
                  <pre style={{ whiteSpace: 'pre-wrap' }}>{MIT(a.copyright)}</pre>
                </details>
              </div>
            ))}
          </section>
          <p className="muted small">Models you download have their own licenses, shown before each download.</p>
        </div>
      </div>
    </>
  );
}
