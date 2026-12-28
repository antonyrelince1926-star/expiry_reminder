# ExpiryBox Architecture

ExpiryBox is a server-rendered Java web application. Its runtime stack is limited to HTML5, CSS3, vanilla JavaScript, Java 17+, Jakarta Servlets 6.0, JSP, JDBC, Apache Tomcat 10.1+, and MySQL 8.0+.

```text
Browser
  HTML5 forms + CSS3 + vanilla JavaScript
        │ HTTP requests
        ▼
Apache Tomcat 10.1+
  ProductsServlet ── forwards views to JSP
        │
        ├── ExpiryEngine: computes days remaining and expiry status
        └── ProductDAO: parameterized SQL through JDBC
                         │
                         ▼
                     MySQL 8.0+
```

The product inventory is served from JSP views. Forms submit to `ProductsServlet`, which validates input and uses `ProductDAO` for database operations. `ExpiryEngine` derives product status from the expiry date instead of relying on a stored status that can become stale.

The add and edit forms collect only the product name, expiry date, quantity, and category. The local demo uses the seeded user with ID `1`; it is a single-user development setup, not a production authentication system. The Tomcat reminder scheduler uses JDBC to generate deduplicated in-app reminders. Inventory CSV backup and restore operate against MySQL; browser-side offline recovery is not provided.
