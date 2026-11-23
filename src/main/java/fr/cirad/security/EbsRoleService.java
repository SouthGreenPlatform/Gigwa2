package fr.cirad.security;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.apache.log4j.Logger;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import com.fasterxml.jackson.databind.JsonNode;

import fr.cirad.security.base.IRoleDefinition;

public class EbsRoleService implements ProviderRoleService {

    private static final Logger LOG = Logger.getLogger(EbsRoleService.class);
    private static final String REQUIRED_ROLE = "GIGWA";
    private static final String ADMIN_SECURITY_GROUP = "ADMIN";
    private static final String DB_CREATOR_SECURITY_GROUP = "DB_CREATOR";
    private static final String READER_SECURITY_GROUP = "READER";
    private static final String BASE_READER_SECURITY_GROUP = "BASE_READER";
    private static final String SUPERVISOR_SECURITY_GROUP = "SUPERVISOR";
    private static final String PROJECT_ENTITY_TYPE = "project";
    private static final String ROLE_SEPARATOR = "$";
    private static final String DB_RESPONSE_FIELD = "crop"; //TODO change to database ?

    private final RestTemplate restTemplate = new RestTemplate();
    private final String profileUrl;

    public EbsRoleService(String profileUrl) {
        this.profileUrl = profileUrl == null ? "" : profileUrl.trim();
    }

    @Override
    public List<GrantedAuthority> getAuthorities(OAuth2User user) {
        if (profileUrl.isEmpty())
            return List.of();
        if (!(user instanceof OidcUser oidcUser) || oidcUser.getIdToken() == null)
            throw new AccessDeniedException(PROFILE_UNAVAILABLE);

        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(oidcUser.getIdToken().getTokenValue());
        headers.setAccept(List.of(MediaType.APPLICATION_JSON));

        JsonNode profile;
        try {
            ResponseEntity<JsonNode> response = restTemplate.exchange(profileUrl, HttpMethod.GET, new HttpEntity<>(headers), JsonNode.class);
            profile = response.getBody();
        } catch (RestClientException e) {
            LOG.warn("Could not load EBS profile: " + e.getMessage());
            throw new AccessDeniedException(PROFILE_UNAVAILABLE);
        }

        JsonNode roles = profile == null ? null : profile.get("roles");
        if (roles == null || !roles.isArray())
            throw new AccessDeniedException(ROLE_NOT_FOUND);

        List<GrantedAuthority> authorities = new ArrayList<>();
        for (JsonNode role : roles) {
            if (!REQUIRED_ROLE.equalsIgnoreCase(role.path("name").asText()))
                continue;

            JsonNode databases = role.path("databases");
            if (databases.isArray()) {
                for (JsonNode database : databases) {
                    String module = database.path(DB_RESPONSE_FIELD).asText().trim();
                    if (module.isEmpty())
                        continue;
                    JsonNode projects = database.path("projects");
                    if (!projects.isArray())
                        continue;
                    for (JsonNode project : projects) {
                        String projectId = project.path("project").asText().trim();
                        String projectRole = project.path("role").asText().trim().toUpperCase(Locale.ROOT);
                        if (projectId.isEmpty() || projectRole.isEmpty())
                            continue;
                        authorities.add(new SimpleGrantedAuthority(module + ROLE_SEPARATOR + PROJECT_ENTITY_TYPE + ROLE_SEPARATOR + projectRole + ROLE_SEPARATOR + projectId));
                    }
                }
            }

            String group = role.path("security_group").asText().trim().toUpperCase(Locale.ROOT);
            if (DB_CREATOR_SECURITY_GROUP.equals(group)) {
                authorities.add(new SimpleGrantedAuthority(IRoleDefinition.ROLE_DB_CREATOR));
                continue;
            }
            if (ADMIN_SECURITY_GROUP.equals(group)) {
                authorities.add(new SimpleGrantedAuthority(IRoleDefinition.ROLE_ADMIN));
                continue;
            }
            String suffix;
            if (READER_SECURITY_GROUP.equals(group) || BASE_READER_SECURITY_GROUP.equals(group))
                suffix = IRoleDefinition.ROLE_DB_READER;
            else if (SUPERVISOR_SECURITY_GROUP.equals(group))
                suffix = IRoleDefinition.ROLE_DB_SUPERVISOR;
            else
                continue;
            JsonNode dbs = role.path("databases");
            if (!dbs.isArray())
                continue;
            for (JsonNode db : dbs) {
                String module = db.asText().trim();
                if (!module.isEmpty())
                    authorities.add(new SimpleGrantedAuthority(module + ROLE_SEPARATOR + suffix));
            }
        }

        if (authorities.isEmpty())
            throw new AccessDeniedException(ROLE_NOT_FOUND);
        return authorities;
    }
}
