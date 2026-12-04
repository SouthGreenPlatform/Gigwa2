package fr.cirad.security.oidc;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import fr.cirad.security.ReloadableInMemoryDaoImpl;
import fr.cirad.security.UserWithMethod;
import org.apache.log4j.Logger;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

@Component
public class GigwaOidcUserService extends OidcUserService {

    private static final Logger LOG = Logger.getLogger(GigwaOidcUserService.class);

    private final OidcClientRegistrationRepository clientRegistrationRepository;
    private final ReloadableInMemoryDaoImpl userDetailsService;

    public GigwaOidcUserService(OidcClientRegistrationRepository clientRegistrationRepository,
                                ReloadableInMemoryDaoImpl userDetailsService) {
        this.clientRegistrationRepository = clientRegistrationRepository;
        this.userDetailsService = userDetailsService;
    }

    @Override
    public OidcUser loadUser(OidcUserRequest userRequest) throws OAuth2AuthenticationException {
        OidcUser oidcUser = super.loadUser(userRequest);
        String registrationId = userRequest.getClientRegistration().getRegistrationId();
        OidcProviderRoleService roleService = clientRegistrationRepository.getRoleService(registrationId);
        if (roleService == null)
            return oidcUser;

        try {
            List<GrantedAuthority> authorities = new ArrayList<>(oidcUser.getAuthorities());
            authorities.addAll(roleService.getAuthorities(oidcUser));
            String userNameAttributeName = userRequest.getClientRegistration().getProviderDetails().getUserInfoEndpoint().getUserNameAttributeName();
            return StringUtils.hasText(userNameAttributeName)
                    ? new DefaultOidcUser(authorities, oidcUser.getIdToken(), oidcUser.getUserInfo(), userNameAttributeName)
                    : new DefaultOidcUser(authorities, oidcUser.getIdToken(), oidcUser.getUserInfo());
        } catch (AccessDeniedException e) {
            String errorCode = e.getMessage();
            if (!OidcProviderRoleService.PROFILE_UNAVAILABLE.equals(errorCode) && !OidcProviderRoleService.ROLE_NOT_FOUND.equals(errorCode))
                errorCode = OidcProviderRoleService.ROLE_NOT_FOUND;
            if (OidcProviderRoleService.ROLE_NOT_FOUND.equals(errorCode))
                deleteExistingAccount(registrationId, oidcUser.getSubject());
            throw new OAuth2AuthenticationException(new OAuth2Error(errorCode, null, null), errorCode);
        }
    }

    private void deleteExistingAccount(String registrationId, String subject) {
        if (subject == null)
            return;
        String method = UserWithMethod.METHOD_OIDC_PREFIX + registrationId.toLowerCase(Locale.ROOT);
        try {
            UserWithMethod existing = userDetailsService.getUserWithMethodByMethodAndSubject(method, subject);
            if (existing != null)
                userDetailsService.deleteUser(existing);
        } catch (Exception e) {
            LOG.warn("Could not delete OAuth2 account for method '" + method + "' and subject '" + subject + "': " + e.getMessage());
        }
    }
}
