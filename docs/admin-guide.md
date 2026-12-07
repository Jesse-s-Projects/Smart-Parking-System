---
title: 'Admin Guide'
hide_description: true
hide_button: true
compact: true
---
[Back to Main Page](index)

Document Version 1.1

### App Setup

Refer to the instructions provided in the repo's README.md for app deployment and configuration.

### Common Problems

* If the site does not load, run `docker ps` to ensure the containers are running, and `docker logs parksmart-app` to see the individual app logs.
* If a map marker is missing after placing it, make sure its location was saved after uploading the image.
* If email fails, check the SMTP settings and sender address.