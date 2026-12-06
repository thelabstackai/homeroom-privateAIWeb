// Publisher details. Replace before deploying (see README → Before you deploy).

export const AppInfo = {
  name: 'Homeroom Private AI',
  version: '1.0.0',
  supportEmail: 'support@gulshadansari.in',
  privacyPolicyURL: 'https://gulshadansari.in/homeroom/privacy',

  /** mailto: link for "Report response"; the user reviews and sends it themselves. Nothing is sent automatically. */
  reportURL(model: string, response: string): string {
    const body = `I want to report an AI response.\n\nModel: ${model}\n\nResponse:\n${response.slice(0, 1500)}\n\nWhat's wrong:\n`;
    return `mailto:${this.supportEmail}?subject=${encodeURIComponent('Homeroom: report AI response')}&body=${encodeURIComponent(body)}`;
  },

  supportURL(): string {
    return `mailto:${this.supportEmail}?subject=${encodeURIComponent('Homeroom support')}`;
  },
};
