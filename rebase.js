const fs = require('fs'); let c = fs.readFileSync(process.argv[2], 'utf8'); c = c.replace(/^pick /, 'edit '); fs.writeFileSync(process.argv[2], c);
