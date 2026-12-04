package fr.cirad.security.oidc;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.ResourceBundle;
import java.util.StringJoiner;

import fr.cirad.tools.Helper;
import fr.cirad.web.controller.security.UserPermissionController;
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

import fr.cirad.security.base.IRoleDefinition;

public class OidcProviderRoleService {

    private static final Logger LOG = Logger.getLogger(OidcProviderRoleService.class);
    private static final String REQUIRED_ROLE = "GIGWA";
    private static final String ADMIN_ROLE = "ADMIN";
    private static final String DB_CREATOR_ROLE = "DB_CREATOR";
    private static final String READER_ROLE = "READER";
    private static final String SUPERVISOR_ROLE = "SUPERVISOR";
    private static final String BASE_READER_ROLE = "BASE_READER";
    private static final String ROLES_BUNDLE = "roles";

    public static final String PROFILE_UNAVAILABLE = "provider_profile_unavailable";
    public static final String ROLE_NOT_FOUND = "gigwa_role_not_found";

    private final RestTemplate restTemplate = new RestTemplate();
    private final String profileUrl;

    public OidcProviderRoleService(String profileUrl) {
        this.profileUrl = profileUrl == null ? "" : profileUrl.trim();
    }

    public List<GrantedAuthority> getAuthorities(OAuth2User user) {
        if (profileUrl.isEmpty())
            return List.of();
        if (!(user instanceof OidcUser oidcUser) || oidcUser.getIdToken() == null)
            throw new AccessDeniedException(PROFILE_UNAVAILABLE);

        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(oidcUser.getIdToken().getTokenValue());
        headers.setAccept(List.of(MediaType.APPLICATION_JSON));

        OidcProviderRoleServiceResponse profile;
        try {
            ResponseEntity<OidcProviderRoleServiceResponse> response = restTemplate.exchange(profileUrl, HttpMethod.GET, new HttpEntity<>(headers), OidcProviderRoleServiceResponse.class);
            profile = response.getBody();
        } catch (RestClientException e) {
            LOG.warn("Could not load EBS profile: " + e.getMessage());
            throw new AccessDeniedException(PROFILE_UNAVAILABLE);
        }

        List<OidcProviderRoleServiceResponse.Role> roles = profile == null ? null : profile.getRoles();
        if (roles == null)
            throw new AccessDeniedException(ROLE_NOT_FOUND);

        List<GrantedAuthority> authorities = new ArrayList<>();
        for (OidcProviderRoleServiceResponse.Role role : roles) {
            if (role == null || !REQUIRED_ROLE.equalsIgnoreCase(clean(role.getName())))
                continue;

            List<OidcProviderRoleServiceResponse.DatabaseRole> dbRoles = role.getDbRoles();
            if (dbRoles != null) {
                for (OidcProviderRoleServiceResponse.DatabaseRole dbRole : dbRoles) {
                    if (dbRole == null)
                        continue;
                    String roleName = clean(dbRole.getRole()).toUpperCase(Locale.ROOT);
                    if (DB_CREATOR_ROLE.equals(roleName)) {
                        authorities.add(new SimpleGrantedAuthority(IRoleDefinition.ROLE_DB_CREATOR));
                        continue;
                    }
                    if (ADMIN_ROLE.equals(roleName)) {
                        authorities.add(new SimpleGrantedAuthority(IRoleDefinition.ROLE_ADMIN));
                        continue;
                    }
                    String suffix;
                    if (READER_ROLE.equals(roleName) || BASE_READER_ROLE.equals(roleName))
                        suffix = IRoleDefinition.ROLE_DB_READER;
                    else if (SUPERVISOR_ROLE.equals(roleName))
                        suffix = IRoleDefinition.ROLE_DB_SUPERVISOR;
                    else
                        continue;
                    String module = clean(dbRole.getDatabase());
                    if (!module.isEmpty())
                        authorities.add(new SimpleGrantedAuthority(module + UserPermissionController.ROLE_STRING_SEPARATOR + suffix));
                }
            }

            String level1Type = getLevel1EntityType(); //project
            if (level1Type == null)
                continue;
            List<OidcProviderRoleServiceResponse.ProjectRole> projectRoles = role.getProjectRoles();
            if (projectRoles != null) {
                for (OidcProviderRoleServiceResponse.ProjectRole projectRole : projectRoles) {
                    if (projectRole == null)
                        continue;
                    String studyDbId = clean(projectRole.getStudyDbId());
                    String[] info = Helper.getInfoFromId(studyDbId, 2);
                    if (info == null)
                        continue;
                    String module = info[0];
                    String projectId = info[1];
                    String projectRoleName = clean(projectRole.getRole()).toUpperCase(Locale.ROOT);
                    if (module.isEmpty() || projectId.isEmpty() || projectRoleName.isEmpty())
                        continue;
                    StringJoiner authority = new StringJoiner(UserPermissionController.ROLE_STRING_SEPARATOR)
                            .add(module)
                            .add(level1Type)
                            .add(projectRoleName)
                            .add(projectId);
                    authorities.add(new SimpleGrantedAuthority(authority.toString()));
                }
            }
        }

        if (authorities.isEmpty())
            throw new AccessDeniedException(ROLE_NOT_FOUND);
        return authorities;
    }

    private static String getLevel1EntityType() {
        try {
            String[] level1Types = ResourceBundle.getBundle(ROLES_BUNDLE, UserPermissionController.resourceControl).getString(UserPermissionController.LEVEL1).trim().split("\\s*,\\s*");
            return level1Types.length == 0 || level1Types[0].isEmpty() ? null : level1Types[0];
        } catch (Exception e) {
            LOG.warn("No entity types found to manage permissions for in roles.properties: " + e.getMessage());
            return null;
        }
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }
}
