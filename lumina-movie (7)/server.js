import express from 'express';
import cors from 'cors';
import http from 'http';
import https from 'https';
import axios from 'axios';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
app.use(cors());

// Middleware to log requests
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  next();
});

app.get('/health', (req, res) => res.send('ok'));

app.get('/test-index', (req, res) => {
  res.sendFile(join(__dirname, 'dist', 'index.html'));
});

app.get('/api/trailer', async (req, res) => {
  const { title } = req.query;
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'TMDB_API_KEY not configured' });
  try {
    const searchRes = await axios.get(`https://api.themoviedb.org/3/search/movie?api_key=${apiKey}&query=${encodeURIComponent(title)}`);
    if (searchRes.data.results.length === 0) return res.status(404).json({ error: 'Movie not found' });
    const movieId = searchRes.data.results[0].id;
    const videosRes = await axios.get(`https://api.themoviedb.org/3/movie/${movieId}/videos?api_key=${apiKey}`);
    const trailer = videosRes.data.results.find(v => v.type === 'Trailer' && v.site === 'YouTube');
    res.json({ trailer: trailer ? `https://www.youtube.com/embed/${trailer.key}` : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The proxy endpoint
app.get('/proxy', (req, res) => {
  const targetUrl = req.query.url;
  console.log('Proxying:', targetUrl);
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
  } catch (e) {
    console.error('Invalid URL:', targetUrl);
    return res.status(400).send('Invalid url');
  }

  const clientMethod = req.method;
  const clientHeaders = { ...req.headers };
  // Remove headers that might interfere with the proxying
  delete clientHeaders.host;
  delete clientHeaders.connection;
  delete clientHeaders['accept-encoding']; // Let Node handle compression
  
  // Important: set the Host header to the target host
  clientHeaders.host = parsedUrl.host;

  const options = {
    method: clientMethod,
    headers: clientHeaders,
  };

  const httpx = parsedUrl.protocol === 'https:' ? https : http;

  const proxyReq = httpx.request(parsedUrl, options, (proxyRes) => {
    // Forward the status code and headers
    res.status(proxyRes.statusCode);
    
    // Copy all headers from the remote server to the client, but avoid overriding necessary headers
    Object.keys(proxyRes.headers).forEach(key => {
      try {
        res.setHeader(key, proxyRes.headers[key]);
      } catch (err) {
        console.warn(`Could not set header ${key}: ${err.message}`);
      }
    });

    // Pipe the response stream to the client
    proxyRes.pipe(res);
  });

  proxyReq.on('error', (e) => {
    console.error(`Proxy Request Error for ${targetUrl}: ${e.message}`);
    if (!res.headersSent) {
      res.status(502).send('Bad Gateway');
    }
  });

  // Handle request errors
  req.on('error', (e) => {
    console.error(`Incoming Request Error: ${e.message}`);
  });

  // End request if GET
  if (req.method === 'GET') {
    proxyReq.end();
  } else {
    req.pipe(proxyReq);
  }
});

// Serve frontend in production
app.use(express.static(join(__dirname, 'dist')));
app.get('*', (req, res) => {
  res.sendFile(join(__dirname, 'dist', 'index.html'));
});

// For development Vite integration, if you run this behind Vite, Vite will be on a different port.
// But we run it as the main server.
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
