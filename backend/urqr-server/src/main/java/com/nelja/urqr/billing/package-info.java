@org.springframework.modulith.ApplicationModule(allowedDependencies = {
        "auth::audit", "auth::hotel", "auth::hotel-dto", "auth::reauth", "auth::roles", "auth::security", "auth::users",
        "common::access", "common::exception", "common::id", "common::payment", "common::realtime", "common::response"})
package com.nelja.urqr.billing;
