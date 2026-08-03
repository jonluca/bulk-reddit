class RedditClient {
  constructor({clientId, clientSecret, refreshToken, userAgent}) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.refreshToken = refreshToken;
    this.userAgent = userAgent;
    this.accessToken = undefined;
    this.accessTokenExpiresAt = 0;
  }

  async getAccessToken(forceRefresh = false) {
    if (!forceRefresh && this.accessToken && Date.now() < this.accessTokenExpiresAt) {
      return this.accessToken;
    }

    const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const response = await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': this.userAgent
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.refreshToken
      })
    });

    if (!response.ok) {
      throw new Error(`Reddit token request failed with status ${response.status}`);
    }

    const data = await response.json();
    this.accessToken = data.access_token;
    this.accessTokenExpiresAt = Date.now() + Math.max(0, data.expires_in - 60) * 1000;
    return this.accessToken;
  }

  async getListing(subreddit, sort, time, retry = true) {
    const token = await this.getAccessToken();
    const url = new URL(`https://oauth.reddit.com/r/${encodeURIComponent(subreddit)}/${sort}`);
    url.searchParams.set('limit', '100');
    if (sort === 'top' || sort === 'controversial') {
      url.searchParams.set('t', time);
    }

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': this.userAgent
      }
    });

    if (response.status === 401 && retry) {
      await this.getAccessToken(true);
      return this.getListing(subreddit, sort, time, false);
    }
    if (!response.ok) {
      throw new Error(`Reddit listing request failed with status ${response.status}`);
    }

    const data = await response.json();
    return data.data.children.map(({data: post}) => ({
      ...post,
      author: {name: post.author}
    }));
  }
}

module.exports = RedditClient;
